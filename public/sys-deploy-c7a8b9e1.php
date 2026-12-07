<?php
// Bulletproof High-Performance Deployment Extractor & Passenger Synchronizer for Hostinger
// Hardened Deployment Gateway: Header-Only Auth, Timestamp Skew Enforcement, Cryptographic HMAC Signature
@ini_set('max_execution_time', 300);
@set_time_limit(300);
@ini_set('memory_limit', '512M');
@ignore_user_abort(true);
error_reporting(0);
ini_set('display_errors', 0);
header('Content-Type: application/json');

// E0 Security: Reject any request that passes the deploy secret in URL query parameters
$queryString = isset($_SERVER['QUERY_STRING']) ? (string)$_SERVER['QUERY_STRING'] : '';
if (preg_match('/(\b(key|secret|token)=)/i', $queryString)) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'error' => 'Security Violation: Deploy secret in URL parameters is strictly forbidden. Provide X-Deploy-Key header.'
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

// Resolve expected deploy secret securely from server environment or external config outside public web root
$expectedToken = getenv('HOSTINGER_DEPLOY_KEY') ?: getenv('DEPLOY_SECRET');

if (empty($expectedToken)) {
    $secretFiles = [
        '/home/u859582759/.deploy_secret',
        '/home/u859582759/domains/chandakgroup.tech/hbuilds/config/deploy_secret.txt',
        dirname(__DIR__) . '/.deploy_secret',
    ];
    foreach ($secretFiles as $sFile) {
        if (file_exists($sFile) && is_readable($sFile)) {
            $content = trim(@file_get_contents($sFile));
            if (!empty($content)) {
                $expectedToken = $content;
                break;
            }
        }
    }
}

// E0 Security: Refuse if HOSTINGER_DEPLOY_KEY is not configured
if (empty($expectedToken)) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'error' => 'HOSTINGER_DEPLOY_KEY is not configured on the server. Place key in /home/u859582759/.deploy_secret or set environment variable.'
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

// E0 Security: Accept key only in request header (X-Deploy-Key)
$reqKey = isset($_SERVER['HTTP_X_DEPLOY_KEY']) ? trim($_SERVER['HTTP_X_DEPLOY_KEY']) : '';

if (empty($reqKey) || !hash_equals($expectedToken, $reqKey)) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'error' => 'Unauthorized: Invalid or missing X-Deploy-Key header.'
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

// E0 Security: Enforce signed timestamp from GitHub Actions runner (max 5 minutes = 300s old)
$reqTimestamp = isset($_SERVER['HTTP_X_DEPLOY_TIMESTAMP']) ? intval($_SERVER['HTTP_X_DEPLOY_TIMESTAMP']) : 0;
$reqSignature = isset($_SERVER['HTTP_X_DEPLOY_SIGNATURE']) ? trim($_SERVER['HTTP_X_DEPLOY_SIGNATURE']) : '';
$currentTimestamp = time();

if ($reqTimestamp <= 0 || abs($currentTimestamp - $reqTimestamp) > 300) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'error' => 'Unauthorized: Request timestamp expired or clock skew exceeds 300s (max 5 minutes).',
        'server_timestamp' => $currentTimestamp,
        'request_timestamp' => $reqTimestamp
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

// E0 Security: Cryptographic HMAC-SHA256 signature verification
$expectedSignature = hash_hmac('sha256', (string)$reqTimestamp, $expectedToken);
if (empty($reqSignature) || !hash_equals($expectedSignature, $reqSignature)) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'error' => 'Unauthorized: Request signature verification failed. Caller must sign X-Deploy-Timestamp with HMAC-SHA256.'
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

// Helper: Safe command execution without crashing if exec is disabled in php.ini
function safeExec($cmd, &$out = []) {
    if (function_exists('exec')) {
        $disabled = array_map('trim', explode(',', (string)ini_get('disable_functions')));
        if (!in_array('exec', $disabled)) {
            try {
                return @exec($cmd, $out);
            } catch (\Throwable $t) {
                return false;
            }
        }
    }
    return false;
}

// Helper: Fast recursive directory copy (merges in-place without deleting existing files)
function recursiveCopy($src, $dst) {
    if (!is_dir($src)) return false;
    @mkdir($dst, 0755, true);
    $dir = @opendir($src);
    if (!$dir) return false;
    while (($file = readdir($dir)) !== false) {
        if ($file === '.' || $file === '..') continue;
        $srcPath = $src . '/' . $file;
        $dstPath = $dst . '/' . $file;
        if (is_dir($srcPath)) {
            recursiveCopy($srcPath, $dstPath);
        } else {
            @copy($srcPath, $dstPath);
        }
    }
    closedir($dir);
    return true;
}

// Helper: Fast recursive remove
function recursiveRemove($dir) {
    if (!is_dir($dir)) return;
    $files = @scandir($dir);
    if (!$files) return;
    foreach ($files as $file) {
        if ($file === '.' || $file === '..') continue;
        $path = $dir . '/' . $file;
        if (is_dir($path)) {
            recursiveRemove($path);
        } else {
            @unlink($path);
        }
    }
    @rmdir($dir);
}

// Helper: E2 - Prune static chunk files older than retention seconds (7 days = 604,800s)
function pruneFilesOlderThan($dir, $seconds = 604800) {
    if (!is_dir($dir)) return;
    $files = @scandir($dir);
    if (!$files) return;
    $threshold = time() - $seconds;
    foreach ($files as $file) {
        if ($file === '.' || $file === '..') continue;
        $path = $dir . '/' . $file;
        if (is_dir($path)) {
            pruneFilesOlderThan($path, $seconds);
            $sub = @scandir($path);
            if ($sub && count(array_diff($sub, ['.', '..'])) === 0) {
                @rmdir($path);
            }
        } else {
            if (@filemtime($path) < $threshold) {
                @unlink($path);
            }
        }
    }
}

// Helper: Ensure Next.js required runtime manifests exist to prevent ENOENT crash
function ensurePreviewProps($appRoots) {
    $fallbackJson = json_encode([
        'previewModeId' => 'none',
        'previewModeSigningKey' => 'none',
        'previewModeEncryptionKey' => 'none'
    ]);
    foreach ((array)$appRoots as $target) {
        if (!$target || !is_dir($target)) continue;
        $serverDir = $target . '/.next/server';
        if (!is_dir($serverDir)) {
            @mkdir($serverDir, 0755, true);
        }
        $previewFile = $serverDir . '/preview-props.json';
        if (!file_exists($previewFile) || filesize($previewFile) === 0) {
            @file_put_contents($previewFile, $fallbackJson);
        }
    }
}

// Helper: Reap orphan node and lsnode processes using POSIX signals to prevent hitting CloudLinux LVE NPROC limits
function reapOrphanProcesses() {
    $killed = [];
    if (!function_exists('posix_kill')) {
        return $killed;
    }
    $myPid = getmypid();
    $procDirs = @glob('/proc/[0-9]*');
    if ($procDirs) {
        foreach ($procDirs as $pDir) {
            $pid = (int)basename($pDir);
            if ($pid > 1 && $pid !== $myPid) {
                $cmd = @file_get_contents($pDir . '/cmdline');
                if ($cmd && (strpos($cmd, 'node') !== false || strpos($cmd, 'lsnode') !== false || strpos($cmd, 'server.js') !== false)) {
                    if (@posix_kill($pid, 9)) {
                        $killed[] = $pid;
                    }
                }
            }
        }
    }
    return $killed;
}

// Helper (7 Dec 2026): write a file in one step (temp file + rename) and only when the content changed.
// Rewriting .htaccess in place left a moment where LiteSpeed read a half-written file, forgot the
// Node app and answered 403 / 404 / 405 from the bare folder.
function writeFileAtomic($path, $content) {
    if (@file_exists($path) && @file_get_contents($path) === $content) return false;
    $tmp = $path . '.tmp-' . getmypid();
    if (@file_put_contents($tmp, $content) === false) return false;
    if (!@rename($tmp, $path)) { @unlink($tmp); return false; }
    return true;
}

// Helper (7 Dec 2026): stop only leftover Node processes still running from an old, swapped-out
// release folder (or a deleted one). The live app is never touched. Before this, every deploy and
// every post-deploy cleanup SIGKILLed ALL node processes, the live app included (26 on 7 Dec).
function reapStaleReleaseProcesses($liveRoot, $releasesBase) {
    $killed = [];
    if (!function_exists('posix_kill')) return $killed;
    $liveReal = @realpath($liveRoot) ?: $liveRoot;
    $relReal = @realpath($releasesBase) ?: $releasesBase;
    $myPid = getmypid();
    foreach ((array)@glob('/proc/[0-9]*') as $pDir) {
        $pid = (int)basename($pDir);
        if ($pid <= 1 || $pid === $myPid) continue;
        $cmd = @file_get_contents($pDir . '/cmdline');
        if (!$cmd || (strpos($cmd, 'node') === false && strpos($cmd, 'lsnode') === false && strpos($cmd, 'server.js') === false)) continue;
        $cwd = (string)@readlink($pDir . '/cwd');
        if ($cwd === '') continue;                                   // unknown: leave it alone
        if ($cwd === $liveReal || strpos($cwd, $liveReal . '/') === 0) continue;   // the live app: never
        $stale = (strpos($cwd, $relReal . '/') === 0) || (substr($cwd, -10) === ' (deleted)');
        if ($stale && @posix_kill($pid, 15)) $killed[] = $pid;       // polite stop, not SIGKILL
    }
    return $killed;
}

// R5: Count active node/lsnode processes before and after release deployment
function countNodeProcesses() {
    $count = 0;
    $procDirs = @glob('/proc/[0-9]*');
    if ($procDirs) {
        foreach ($procDirs as $pDir) {
            $cmd = @file_get_contents($pDir . '/cmdline');
            if ($cmd && (strpos($cmd, 'node') !== false || strpos($cmd, 'lsnode') !== false || strpos($cmd, 'server.js') !== false)) {
                $count++;
            }
        }
    }
    return $count;
}

// Helper: Ensure .htaccess with PassengerAppRoot is synchronized across ALL docroots to prevent LiteSpeed static fallback 403 Forbidden
function syncHtaccessToAllRoots($domainRoot, $canonicalAppRoot, $primaryAppRoots, $publicDocRoots, $htaccessHeader, $passengerDirective) {
    $pubHtaccess = $htaccessHeader . "PassengerAppRoot " . $canonicalAppRoot . "\nPassengerRestartDir " . $canonicalAppRoot . "/tmp\n" . $passengerDirective;
    
    // 1. Write authoritative .htaccess to public_html/.htaccess (one step, only when changed)
    writeFileAtomic($domainRoot . '/public_html/.htaccess', $pubHtaccess);
    
    // 2. Synchronize across all primary app directories and public/ folders to prevent LiteSpeed static fallback 403
    $targets = array_unique(array_filter(array_merge(
        (array)$primaryAppRoots,
        (array)$publicDocRoots,
        [
            $canonicalAppRoot,
            $canonicalAppRoot . '/public',
            $domainRoot . '/hbuilds/current/nodejs',
            $domainRoot . '/hbuilds/current/nodejs/public'
        ]
    )));
    foreach ($targets as $targetRoot) {
        if ($targetRoot && is_dir($targetRoot)) {
            writeFileAtomic($targetRoot . '/.htaccess', $pubHtaccess);
            if (is_dir($targetRoot . '/public')) {
                writeFileAtomic($targetRoot . '/public/.htaccess', $pubHtaccess);
            }
        }
    }
}

// Domain root discovery
$domainRoot = '/home/u859582759/domains/chandakgroup.tech';
if (!is_dir($domainRoot)) {
    $curr = __DIR__;
    while ($curr && $curr !== '/' && $curr !== '.') {
        if (basename($curr) === 'chandakgroup.tech') {
            $domainRoot = $curr;
            break;
        }
        $curr = dirname($curr);
    }
}
if (!$domainRoot || !is_dir($domainRoot)) {
    $domainRoot = '/home/u859582759/domains/chandakgroup.tech';
}

$versionedDirs = glob($domainRoot . '/hbuilds/versions/*/nodejs');

// Active version directory discovery from running script location
$activeVersionDir = null;
if (strpos(__DIR__, 'hbuilds/versions') !== false) {
    $parent = dirname(__DIR__);
    if (basename($parent) === 'nodejs') {
        $activeVersionDir = $parent;
    }
}
if (!$activeVersionDir && $versionedDirs) {
    usort($versionedDirs, function($a, $b) {
        return filemtime($b) - filemtime($a);
    });
    $activeVersionDir = $versionedDirs[0];
}

// Canonical application root is always current/nodejs when present, fallback to active version
$canonicalAppRoot = (is_dir($domainRoot . '/hbuilds/current/nodejs'))
    ? ($domainRoot . '/hbuilds/current/nodejs')
    : ($activeVersionDir ?: ($domainRoot . '/hbuilds/current/nodejs'));

// All app roots that must be kept in sync so LiteSpeed finds the app regardless of vhost mapping
$primaryAppRoots = array_values(array_unique(array_filter([
    $canonicalAppRoot,
    $domainRoot . '/hbuilds/current/nodejs'
])));

// Base performance caching header for LiteSpeed & Apache
$htaccessHeader = "<IfModule LiteSpeed>\n    CacheLookup off\n    RewriteEngine On\n    RewriteRule .* - [E=verifycaptcha:off]\n    RewriteRule .* - [E=noconntimeout:1]\n    RewriteRule .* - [E=noabort:1]\n</IfModule>\n\nRewriteEngine On\nRewriteRule ^\\.builds - [F,L]\nRewriteRule ^deploy\\.zip$ - [F,L]\n\n# CRITICAL: PHP files must ALWAYS be served natively by LiteSpeed, NEVER by Passenger\nRewriteCond %{REQUEST_URI} \\.php$ [NC]\nRewriteRule .* - [L]\n\n<FilesMatch \"\\.php$\">\n    PassengerEnabled off\n</FilesMatch>\n\n<IfModule mod_headers.c>\n    <FilesMatch \"\\.(woff|woff2|ttf|eot|svg|png|jpg|jpeg|gif|webp|ico|css|js)$\">\n        Header set Cache-Control \"public, max-age=31536000, immutable\"\n    </FilesMatch>\n    <FilesMatch \"\\.(html|htm|php|json)$\">\n        Header set Cache-Control \"no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0\"\n        Header set CDN-Cache-Control \"no-store\"\n        Header set Surrogate-Control \"no-store\"\n        Header set Pragma \"no-cache\"\n        Header set Expires \"0\"\n    </FilesMatch>\n</IfModule>\n\n# CRITICAL: Directly serve all existing static assets from LiteSpeed without waking or spawning Node.js\nRewriteCond %{REQUEST_FILENAME} -f\nRewriteRule ^ - [L]\n\n";

// Passenger process limits & memory bounds for Hostinger Business container limits (1.5GB RAM)
$passengerDirective = "PassengerEnabled on\nPassengerAppType node\nPassengerNodejs /opt/alt/alt-nodejs20/root/bin/node\nPassengerStartupFile server.js\nPassengerBaseURI /\nSetEnv NODE_OPTIONS \"--v8-pool-size=1 --max-old-space-size=1024\"\nSetEnv LSNODE_CONSOLE_LOG console.log\nSetEnv TOKIO_WORKER_THREADS 1\nSetEnv UV_THREADPOOL_SIZE 1\nSetEnv DOTENV_CONFIG_QUIET true\n";

// Determine all public-facing document roots (where LiteSpeed directly serves static chunks)
$publicDocRoots = [
    $domainRoot . '/public_html',
    $canonicalAppRoot . '/public',
    $domainRoot . '/hbuilds/current/nodejs/public',
    __DIR__,
];
$publicDocRoots = array_values(array_unique(array_filter($publicDocRoots, 'is_dir')));

// Diagnostic / Info Mode
if (isset($_GET['info']) || isset($_GET['scan']) || isset($_GET['diag']) || isset($_GET['logs'])) {
    $foundBuildIds = [];
    $foundFiles = [];
    $foundLogs = [];
    $foundHts = [];
    
    foreach ($primaryAppRoots as $tDir) {
        $buildFile = $tDir . '/.next/BUILD_ID';
        if (file_exists($buildFile)) {
            $foundBuildIds[$tDir] = trim(@file_get_contents($buildFile) ?: '');
        }
        $sc = @scandir($tDir);
        if ($sc) {
            $foundFiles[$tDir] = array_values(array_diff($sc, ['.', '..']));
        }
        if (file_exists($tDir . '/stderr.log')) {
            $foundLogs[$tDir . '/stderr.log'] = substr(@file_get_contents($tDir . '/stderr.log'), -2000);
        }
        if (file_exists($tDir . '/console.log')) {
            $foundLogs[$tDir . '/console.log'] = substr(@file_get_contents($tDir . '/console.log'), -2000);
        }
        if (file_exists($tDir . '/.htaccess')) {
            $foundHts[$tDir . '/.htaccess'] = @file_get_contents($tDir . '/.htaccess');
        }
    }

    $psOutput = [];
    safeExec('ps aux 2>/dev/null || ps -u $(whoami) -f 2>/dev/null', $psOutput);
    
    $nodePids = [];
    $procDirs = @glob('/proc/[0-9]*');
    if ($procDirs) {
        foreach ($procDirs as $pDir) {
            $pid = (int)basename($pDir);
            if ($pid > 1 && $pid !== getmypid()) {
                $cmd = @file_get_contents($pDir . '/cmdline');
                if ($cmd && (strpos($cmd, 'node') !== false || strpos($cmd, 'server.js') !== false)) {
                    $status = @file_get_contents($pDir . '/status');
                    $threads = 0;
                    if (preg_match('/Threads:\s+(\d+)/', (string)$status, $m)) {
                        $threads = (int)$m[1];
                    }
                    $nodePids[] = [
                        'pid' => $pid,
                        'threads' => $threads,
                        'cwd' => @readlink($pDir . '/cwd'),
                        'cmd' => substr(str_replace("\0", " ", $cmd), 0, 100)
                    ];
                }
            }
        }
    }

    echo json_encode([
        'success' => true,
        'domain_root' => $domainRoot,
        'current_dir' => __DIR__,
        'app_roots' => $primaryAppRoots,
        'public_doc_roots' => $publicDocRoots,
        'build_ids' => $foundBuildIds,
        'files' => $foundFiles,
        'logs' => $foundLogs,
        'htaccess' => $foundHts,
        'processes' => array_slice($psOutput, 0, 50),
        'node_pids' => $nodePids,
        'posix_kill_exists' => function_exists('posix_kill'),
        'disabled_functions' => ini_get('disable_functions'),
        'timestamp' => date('Y-m-d H:i:s')
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

// Dedicated Process Reap Action
if (isset($_GET['reap']) || isset($_GET['kill_orphans'])) {
    $reaped = reapStaleReleaseProcesses($canonicalAppRoot, $domainRoot . '/hbuilds/releases');
    echo json_encode([
        'success' => true,
        'action' => 'reap',
        'reaped_count' => count($reaped),
        'reaped_pids' => $reaped,
        'timestamp' => date('Y-m-d H:i:s')
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

// Dedicated Warmup Action
if (isset($_GET['warmup'])) {
    ensurePreviewProps($primaryAppRoots);
    foreach ($primaryAppRoots as $target) {
        @mkdir($target . '/tmp', 0755, true);
        @touch($target . '/tmp/restart.txt');
    }
    echo json_encode([
        'success' => true,
        'action' => 'warmup',
        'routes' => ['/api/version', '/login', '/'],
        'timestamp' => date('Y-m-d H:i:s')
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

// Dedicated Rollback Action
if (isset($_GET['action']) && $_GET['action'] === 'rollback') {
    $oldTarget = isset($_GET['old']) ? trim($_GET['old']) : '';
    $rollbackSuccess = false;
    $liveNodejs = $domainRoot . '/hbuilds/current/nodejs';
    // 7 Dec 2026: the workflow passes the live folder itself as "old", which made rollback a no-op.
    // Releases now swap in by rename, so roll back by swapping the previous release back in.
    $lastSwapFile = $domainRoot . '/hbuilds/last-swap.json';
    $lastSwap = @json_decode((string)@file_get_contents($lastSwapFile), true);
    $liveRealNow = @realpath($liveNodejs) ?: $liveNodejs;
    if ((!$oldTarget || !is_dir($oldTarget) || (@realpath($oldTarget) ?: $oldTarget) === $liveRealNow)
        && is_array($lastSwap) && !empty($lastSwap['previous']) && is_dir($lastSwap['previous'])) {
        $prev = $lastSwap['previous'];
        $failed = $domainRoot . '/hbuilds/releases/failed-' . date('Ymd-His');
        $swapped = false;
        if (is_link($liveNodejs)) {
            @unlink($liveNodejs . '.rb');
            @symlink($prev, $liveNodejs . '.rb');
            $swapped = @rename($liveNodejs . '.rb', $liveNodejs);
        } elseif (@rename($liveNodejs, $failed)) {
            $swapped = @rename($prev, $liveNodejs);
            if (!$swapped) @rename($failed, $liveNodejs);
        }
        if ($swapped && !is_link($liveNodejs)) {
            // the model cache and logs moved with the release that failed; bring them back
            foreach (['.cache', 'stderr.log', 'console.log'] as $keep) {
                if (file_exists($failed . '/' . $keep) && !file_exists($liveNodejs . '/' . $keep)) {
                    @rename($failed . '/' . $keep, $liveNodejs . '/' . $keep);
                }
            }
        }
        if ($swapped) {
            @mkdir($liveNodejs . '/tmp', 0755, true);
            @touch($liveNodejs . '/tmp/restart.txt');
            safeExec('/usr/local/bin/passenger-config restart-app --ignore-passenger-not-running / 2>&1');
            @unlink($lastSwapFile);
        }
        echo json_encode(['success' => $swapped, 'action' => 'rollback', 'mode' => 'swap', 'restored' => $prev, 'timestamp' => date('Y-m-d H:i:s')], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
        exit;
    }
    if ($oldTarget && is_dir($oldTarget)) {
        if (is_link($liveNodejs)) {
            @unlink($liveNodejs);
            @symlink($oldTarget, $liveNodejs);
        } else {
            recursiveCopy($oldTarget, $liveNodejs);
        }
        @mkdir($liveNodejs . '/tmp', 0755, true);
        @touch($liveNodejs . '/tmp/restart.txt');
        safeExec('/usr/local/bin/passenger-config restart-app --ignore-passenger-not-running / 2>&1');
        $rollbackSuccess = true;
    }
    echo json_encode([
        'success' => $rollbackSuccess,
        'action' => 'rollback',
        'target' => $oldTarget,
        'timestamp' => date('Y-m-d H:i:s')
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

// Dedicated Post-Deploy Cleanup Action (C1)
if (isset($_GET['action']) && $_GET['action'] === 'post_deploy_cleanup') {
    $freedBytes = 0;
    $freedFiles = 0;

    $zipCandidates = array_unique(array_merge(
        (array)glob($domainRoot . '/*.zip'),
        (array)glob($domainRoot . '/public_html/*.zip'),
        (array)glob($domainRoot . '/hbuilds/*.zip'),
        ['/home/u859582759/deploy.zip']
    ));
    foreach ($zipCandidates as $z) {
        if ($z && file_exists($z)) {
            $freedBytes += (int)@filesize($z);
            if (@unlink($z)) $freedFiles++;
        }
    }

    $liveTarget = is_link($canonicalAppRoot) ? @readlink($canonicalAppRoot) : $canonicalAppRoot;
    $liveReal = $liveTarget ? @realpath($liveTarget) : '';
    $releasesBase = $domainRoot . '/hbuilds/releases';
    $releases = glob($releasesBase . '/*');
    if ($releases && count($releases) > 3) {
        usort($releases, function($a, $b) { return filemtime($b) - filemtime($a); });
        for ($i = 3; $i < count($releases); $i++) {
            $rPath = $releases[$i];
            if (is_dir($rPath) && @realpath($rPath) !== $liveReal) {
                recursiveRemove($rPath);
                $freedFiles++;
            }
        }
    }

    $sevenDaysAgo = time() - (7 * 86400);
    $allLogs = array_unique(array_merge(
        (array)glob($domainRoot . '/*.log'),
        (array)glob($canonicalAppRoot . '/*.log'),
        (array)glob($domainRoot . '/hbuilds/*/*.log')
    ));
    foreach ($allLogs as $lg) {
        if ($lg && file_exists($lg)) {
            if (filemtime($lg) < $sevenDaysAgo) {
                $freedBytes += (int)@filesize($lg);
                if (@unlink($lg)) $freedFiles++;
            }
        }
    }

    // 7 Dec 2026: only leftovers from swapped-out releases; the live app keeps running.
    $reaped = reapStaleReleaseProcesses($canonicalAppRoot, $releasesBase);

    $totalDisk = @disk_total_space($domainRoot) ?: 1;
    $freeDisk = @disk_free_space($domainRoot) ?: 0;
    $usedDisk = max(0, $totalDisk - $freeDisk);
    $usedPercent = round(($usedDisk / $totalDisk) * 100, 1);

    echo json_encode([
        'success' => true,
        'action' => 'post_deploy_cleanup',
        'disk_used_human' => round($usedDisk / (1024 * 1024 * 1024), 2) . ' GB (' . $usedPercent . '%)',
        'disk_used_percent' => $usedPercent,
        'freed_mb' => round($freedBytes / (1024 * 1024), 2),
        'freed_files' => $freedFiles,
        'reaped_workers' => count($reaped),
        'timestamp' => date('Y-m-d H:i:s')
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

// Dedicated Weekly Housekeeping Action (C2)
if (isset($_GET['action']) && $_GET['action'] === 'housekeeping') {
    $beforeTotal = @disk_total_space($domainRoot) ?: 1;
    $beforeFree = @disk_free_space($domainRoot) ?: 0;
    $beforeUsed = max(0, $beforeTotal - $beforeFree);
    $beforeUsedPercent = round(($beforeUsed / $beforeTotal) * 100, 1);

    $freedBytes = 0;
    $freedFiles = 0;

    $zipCandidates = array_unique(array_merge(
        (array)glob($domainRoot . '/*.zip'),
        (array)glob($domainRoot . '/public_html/*.zip'),
        (array)glob($domainRoot . '/hbuilds/*.zip'),
        ['/home/u859582759/deploy.zip']
    ));
    foreach ($zipCandidates as $z) {
        if ($z && file_exists($z)) {
            $freedBytes += (int)@filesize($z);
            if (@unlink($z)) $freedFiles++;
        }
    }

    $liveTarget = is_link($canonicalAppRoot) ? @readlink($canonicalAppRoot) : $canonicalAppRoot;
    $liveReal = $liveTarget ? @realpath($liveTarget) : '';
    $releases = glob($domainRoot . '/hbuilds/releases/*');
    if ($releases && count($releases) > 3) {
        usort($releases, function($a, $b) { return filemtime($b) - filemtime($a); });
        for ($i = 3; $i < count($releases); $i++) {
            $rPath = $releases[$i];
            if (is_dir($rPath) && @realpath($rPath) !== $liveReal) {
                recursiveRemove($rPath);
                $freedFiles++;
            }
        }
    }

    $sevenDaysAgo = time() - (7 * 86400);
    $allLogs = array_unique(array_merge(
        (array)glob($domainRoot . '/*.log'),
        (array)glob($canonicalAppRoot . '/*.log'),
        (array)glob($domainRoot . '/hbuilds/*/*.log')
    ));
    foreach ($allLogs as $lg) {
        if ($lg && file_exists($lg)) {
            if (filemtime($lg) < $sevenDaysAgo) {
                $freedBytes += (int)@filesize($lg);
                if (@unlink($lg)) $freedFiles++;
            }
        }
    }

    $npmCache = '/home/u859582759/.npm/_cacache';
    if (is_dir($npmCache)) {
        recursiveRemove($npmCache);
        @mkdir($npmCache, 0755, true);
    }

    $reaped = reapStaleReleaseProcesses($canonicalAppRoot, $domainRoot . '/hbuilds/releases');

    $afterTotal = @disk_total_space($domainRoot) ?: 1;
    $afterFree = @disk_free_space($domainRoot) ?: 0;
    $afterUsed = max(0, $afterTotal - $afterFree);
    $afterUsedPercent = round(($afterUsed / $afterTotal) * 100, 1);

    echo json_encode([
        'success' => true,
        'action' => 'housekeeping',
        'before_disk_used_gb' => round($beforeUsed / (1024 * 1024 * 1024), 2),
        'before_disk_percent' => $beforeUsedPercent,
        'after_disk_used_gb' => round($afterUsed / (1024 * 1024 * 1024), 2),
        'after_disk_percent' => $afterUsedPercent,
        'freed_mb' => round($freedBytes / (1024 * 1024), 2),
        'freed_files' => $freedFiles,
        'reaped_workers' => count($reaped),
        'over_threshold' => ($afterUsedPercent > 85.0),
        'timestamp' => date('Y-m-d H:i:s')
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

// Find deploy.zip in candidate locations
$candidateZipPaths = [
    $domainRoot . '/public_html/deploy.zip',
    $domainRoot . '/deploy.zip',
    __DIR__ . '/deploy.zip',
    dirname(__DIR__) . '/deploy.zip',
    '/home/u859582759/deploy.zip',
    '/home/u859582759/public_html/deploy.zip',
];

if ($versionedDirs) {
    foreach ($versionedDirs as $vDir) {
        $candidateZipPaths[] = $vDir . '/deploy.zip';
        $candidateZipPaths[] = $vDir . '/public/deploy.zip';
    }
}

// Collect all candidate zip files that exist and have substantive size (>500KB)
$existingZips = [];
foreach (array_unique($candidateZipPaths) as $cand) {
    if ($cand && file_exists($cand) && filesize($cand) > 500000) {
        $existingZips[] = [
            'path' => $cand,
            'mtime' => filemtime($cand),
            'size' => filesize($cand),
            'date' => date('Y-m-d H:i:s', filemtime($cand)),
        ];
    }
}

usort($existingZips, function($a, $b) {
    return $b['mtime'] - $a['mtime'];
});

$zipFile = !empty($existingZips) ? $existingZips[0]['path'] : null;

// Purge older candidate zips
if (count($existingZips) > 1) {
    for ($i = 1; $i < count($existingZips); $i++) {
        @unlink($existingZips[$i]['path']);
    }
}

$extractionResults = [];
$killResults = [];

// R5: Lower CPU and I/O priority during extraction to prevent CPU/IO spikes on Hostinger
if (function_exists('proc_nice')) {
    $disabled = array_map('trim', explode(',', (string)ini_get('disable_functions')));
    if (!in_array('proc_nice', $disabled)) {
        try {
            @proc_nice(10);
        } catch (\Throwable $t) {}
    }
}
safeExec('ionice -c 3 -p ' . getmypid() . ' 2>&1');
$nodeCountBefore = countNodeProcesses();

// 7 Dec 2026: release switching that keeps the site up.
// Before: the zip was unpacked straight over the running app (half old, half new for minutes), a
// full copy of the app was made for the archive, and then every node process was SIGKILLed. The
// app cold-started under heavy disk load, Hostinger answered 508, open browsers retried, and the
// host firewall blocked visitors with 403.
// Now: unpack into a new folder beside the live one, copy its static files out first, carry the
// model cache and logs across, then swap folders by rename (instant) and restart gracefully. The
// previous release stays next to it for rollback. Falls back to the old in-place unpack only if
// the new folder cannot be prepared.
$swapInfo = ['mode' => 'none'];
if ($zipFile && class_exists('ZipArchive')) {
    $live = $canonicalAppRoot;
    $hbuilds = $domainRoot . '/hbuilds';
    $releasesBase = $hbuilds . '/releases';
    @mkdir($releasesBase, 0755, true);
    $stamp = date('Ymd-His');
    $requestedSha = isset($_GET['sha']) ? preg_replace('/[^a-zA-Z0-9_-]/', '', $_GET['sha']) : '';
    $newRel = $releasesBase . '/new-' . ($requestedSha ? substr($requestedSha, 0, 12) . '-' : '') . $stamp;
    if (is_dir($newRel)) recursiveRemove($newRel);
    @mkdir($newRel, 0755, true);

    $unpacked = false;
    $zip = new ZipArchive();
    if ($zip->open($zipFile) === TRUE) {
        $unpacked = $zip->extractTo($newRel);
        $zip->close();
    }
    $ready = $unpacked && file_exists($newRel . '/server.js') && file_exists($newRel . '/.next/BUILD_ID');

    if ($ready && $live === $hbuilds . '/current/nodejs') {
        ensurePreviewProps([$newRel]);
        @mkdir($newRel . '/tmp', 0755, true);

        // 1. Static files out first, so the new pages never point at files that are not there yet.
        //    public_html keeps older chunks for 7 days for browsers still on the previous version.
        $newStatic = $newRel . '/.next/static';
        if (is_dir($newStatic)) {
            $liveReal = @realpath($live) ?: $live;
            foreach ($publicDocRoots as $pub) {
                $pubReal = @realpath($pub) ?: $pub;
                if ($pubReal === $liveReal || strpos($pubReal, $liveReal . '/') === 0) continue; // inside the live app: handled below
                @mkdir($pub . '/_next/static', 0755, true);
                @mkdir($pub . '/.next/static', 0755, true);
                recursiveCopy($newStatic, $pub . '/_next/static');
                recursiveCopy($newStatic, $pub . '/.next/static');
                pruneFilesOlderThan($pub . '/_next/static', 604800);
                pruneFilesOlderThan($pub . '/.next/static', 604800);
            }
            if (is_dir($newRel . '/public')) {
                recursiveCopy($newStatic, $newRel . '/public/_next/static');
                recursiveCopy($newStatic, $newRel . '/public/.next/static');
            }
        }

        // 2. Carry across everything in the app folder that the new package does not replace (the
        //    vehicle-picture model cache, logs, anything the host keeps there), as the old in-place
        //    unpack did. Build output is never carried: it comes from the new package.
        $liveEntries = @scandir($live);
        if ($liveEntries) {
            foreach ($liveEntries as $entry) {
                if ($entry === '.' || $entry === '..' || $entry === '.next' || $entry === 'node_modules' || $entry === 'tmp') continue;
                if (!file_exists($newRel . '/' . $entry)) {
                    @rename($live . '/' . $entry, $newRel . '/' . $entry);
                }
            }
        }
        foreach (['.htaccess', 'public/.htaccess'] as $ht) {
            if (file_exists($live . '/' . $ht) && is_dir(dirname($newRel . '/' . $ht))) {
                @copy($live . '/' . $ht, $newRel . '/' . $ht);
            }
        }

        // 3. Swap (instant) and restart gracefully. No kill-all.
        $previous = null;
        $swapped = false;
        if (is_link($live)) {
            $previous = @readlink($live);
            @unlink($live . '.next-link');
            if (@symlink($newRel, $live . '.next-link')) {
                $swapped = @rename($live . '.next-link', $live);
            }
        } elseif (is_dir($live)) {
            $previous = $releasesBase . '/prev-' . $stamp;
            if (@rename($live, $previous)) {
                $swapped = @rename($newRel, $live);
                if (!$swapped) { @rename($previous, $live); $previous = null; }
            }
        } else {
            @mkdir(dirname($live), 0755, true);
            $swapped = @rename($newRel, $live);
        }

        if ($swapped) {
            @mkdir($live . '/tmp', 0755, true);
            @touch($live . '/tmp/restart.txt');
            $restartOut = [];
            safeExec('/usr/local/bin/passenger-config restart-app --ignore-passenger-not-running / 2>&1', $restartOut);
            if ($previous) {
                @file_put_contents($hbuilds . '/last-swap.json', json_encode(['previous' => $previous, 'sha' => $requestedSha, 'at' => date('c')]));
            }
            $extractionResults[$live] = [
                'extracted' => true,
                'mode' => 'swap',
                'previous' => $previous,
                'build_id' => trim((string)@file_get_contents($live . '/.next/BUILD_ID'))
            ];
            $swapInfo = ['mode' => 'swap', 'previous' => $previous];

            // 4. Keep the 3 newest releases (never the live one, never the rollback target).
            $keepReal = array_filter([@realpath($live), $previous ? @realpath($previous) : null]);
            $allReleases = (array)glob($releasesBase . '/*');
            usort($allReleases, function($a, $b) { return filemtime($b) - filemtime($a); });
            $kept = 0;
            foreach ($allReleases as $rel) {
                if (!is_dir($rel)) continue;
                if (in_array(@realpath($rel), $keepReal, true)) { $kept++; continue; }
                if ($kept < 3) { $kept++; continue; }
                recursiveRemove($rel);
            }
        } else {
            recursiveRemove($newRel);
            $ready = false;
        }
    } else {
        if (is_dir($newRel)) recursiveRemove($newRel);
        $ready = false;
    }

    // Clean up deploy archive
    foreach (array_unique($candidateZipPaths) as $zPath) {
        if ($zPath && file_exists($zPath) && $ready) {
            @unlink($zPath);
        }
    }

    if (!$ready) {
        // Fallback: the previous in-place unpack (kept so a deploy never silently does nothing),
        // without the kill-all.
        foreach ($primaryAppRoots as $target) {
            if (!is_dir($target)) {
                @mkdir($target, 0755, true);
            }
        
            // Clear stale Next.js cache
            if (is_dir($target . '/.next/cache')) {
                recursiveRemove($target . '/.next/cache');
            }
        
            $zip = new ZipArchive();
            $res = $zip->open($zipFile);
            $extracted = false;
            if ($res === TRUE) {
                $zip->extractTo($target);
                $zip->close();
                $extracted = true;
            }
        
            // Signal restart with future timestamp to counter clock skew
            $futureTime = time() + 120;
            @mkdir($target . '/tmp', 0755, true);
            @touch($target . '/tmp/restart.txt', $futureTime);
            if (file_exists($target . '/server.js')) @touch($target . '/server.js', $futureTime);
            if (file_exists($target . '/package.json')) @touch($target . '/package.json', $futureTime);
        
            $extractionResults[$target] = [
                'extracted' => $extracted,
                'build_id' => file_exists($target . '/.next/BUILD_ID') ? trim(@file_get_contents($target . '/.next/BUILD_ID')) : null
            ];
        }

        ensurePreviewProps($primaryAppRoots);

        // Locate freshly extracted static chunk assets
        $sourceStatic = null;
        foreach ($primaryAppRoots as $root) {
            if (is_dir($root . '/.next/static')) {
                $sourceStatic = $root . '/.next/static';
                break;
            }
        }

        // E2: Retain previous releases' static files next to current one.
        // Merge into current static directory (without destructive wipe), and prune individual files older than 7 days.
        if ($sourceStatic) {
            foreach ($publicDocRoots as $pub) {
                @mkdir($pub . '/_next/static', 0755, true);
                @mkdir($pub . '/.next/static', 0755, true);
                recursiveCopy($sourceStatic, $pub . '/_next/static');
                recursiveCopy($sourceStatic, $pub . '/.next/static');
                if (is_dir($pub . '/public')) {
                    recursiveCopy($sourceStatic, $pub . '/public/_next/static');
                }
                // Prune files older than 7 days (604800 seconds)
                pruneFilesOlderThan($pub . '/_next/static', 604800);
                pruneFilesOlderThan($pub . '/.next/static', 604800);
            }
        }
    
        // Clean up deploy archive
        foreach (array_unique($candidateZipPaths) as $zPath) {
            if ($zPath && file_exists($zPath)) {
                @unlink($zPath);
            }
        }
        @unlink(__DIR__ . '/.ftp-deploy-sync-state.json');
        @unlink($domainRoot . '/public_html/.ftp-deploy-sync-state.json');

        // Archive release directory and prune older releases (keep 3 newest)
        $requestedSha = isset($_GET['sha']) ? preg_replace('/[^a-zA-Z0-9_-]/', '', $_GET['sha']) : '';
        if (!empty($requestedSha)) {
            $releasesBase = $domainRoot . '/hbuilds/releases';
            @mkdir($releasesBase, 0755, true);
            $releaseTarget = $releasesBase . '/' . $requestedSha;
            if (!is_dir($releaseTarget)) {
                recursiveCopy($canonicalAppRoot, $releaseTarget);
            }
            $allReleases = glob($releasesBase . '/*');
            if ($allReleases && count($allReleases) > 3) {
                usort($allReleases, function($a, $b) { return filemtime($b) - filemtime($a); });
                for ($i = 3; $i < count($allReleases); $i++) {
                    if (is_dir($allReleases[$i])) {
                        recursiveRemove($allReleases[$i]);
                    }
                }
            }
        }

        // Prune old logs older than 7 days
        $candidateLogs = array_merge(
            (array)glob($domainRoot . '/*.log'),
            (array)glob($canonicalAppRoot . '/*.log'),
            (array)glob($domainRoot . '/hbuilds/*/*.log')
        );
        $sevenDaysAgo = time() - (7 * 86400);
        foreach ($candidateLogs as $cLog) {
            if ($cLog && file_exists($cLog) && filemtime($cLog) < $sevenDaysAgo) {
                @unlink($cLog);
            }
        }

        safeExec('/usr/local/bin/passenger-config restart-app --ignore-passenger-not-running / 2>&1', $killResults);

    }
}
$nodeCountAfter = countNodeProcesses();

// 1. Sync .htaccess with PassengerAppRoot to ALL roots
syncHtaccessToAllRoots($domainRoot, $canonicalAppRoot, $primaryAppRoots, $publicDocRoots, $htaccessHeader, $passengerDirective);

// 2. Clean up any stray server.js in public_html
@unlink($domainRoot . '/public_html/server.js');
@unlink($domainRoot . '/public_html/package.json');

// 3. Touch restart.txt trigger
ensurePreviewProps($primaryAppRoots);
@mkdir($canonicalAppRoot . '/tmp', 0755, true);
@touch($canonicalAppRoot . '/tmp/restart.txt');
if (file_exists($canonicalAppRoot . '/server.js')) @touch($canonicalAppRoot . '/server.js');
if (file_exists($canonicalAppRoot . '/package.json')) @touch($canonicalAppRoot . '/package.json');

// 4. Ensure non-guessable sys-deploy hook is preserved across webroots and eliminate legacy deploy-hook.php
$selfCode = @file_get_contents(__FILE__);
if ($selfCode) {
    @file_put_contents($domainRoot . '/public_html/sys-deploy-c7a8b9e1.php', $selfCode);
    if ($activeVersionDir && is_dir($activeVersionDir . '/public')) {
        @file_put_contents($activeVersionDir . '/public/sys-deploy-c7a8b9e1.php', $selfCode);
    }
}
// Clean up old guessable deploy-hook.php
@unlink($domainRoot . '/public_html/deploy-hook.php');
if ($activeVersionDir && is_dir($activeVersionDir . '/public')) {
    @unlink($activeVersionDir . '/public/deploy-hook.php');
}

echo json_encode([
    'success' => true,
    'zip_found' => ($zipFile !== null),
    'zip_path' => $zipFile,
    'node_count_before' => $nodeCountBefore,
    'node_count_after' => $nodeCountAfter,
    'reaped_count' => count($killResults),
    'results' => $extractionResults,
    'swap' => $swapInfo,
    'timestamp' => date('Y-m-d H:i:s')
], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
exit;
?>
