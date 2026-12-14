import './globals.css'
import { Inter, Outfit, Roboto } from 'next/font/google'
import WorkspaceShell from '@/components/layout/WorkspaceShell'
import { ThemeProvider } from '@/components/theme/ThemeProvider'
import ClientSessionManager from '@/components/auth/ClientSessionManager'
import AppScreensaver from '@/components/auth/AppScreensaver'
import QueryProvider from '@/components/providers/QueryProvider'
import GlobalAutoRefresh from '@/components/layout/GlobalAutoRefresh'
import { PermissionsProvider } from '@/components/providers/PermissionsProvider'
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import './styles/toast.css';
import './styles/vendor-overrides.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const outfit = Outfit({ subsets: ['latin'], variable: '--font-outfit' })
const roboto = Roboto({ subsets: ['latin'], weight: ['300', '400', '500', '700'], variable: '--font-roboto' })

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  // pinch-to-zoom stays available (30 Nov 2026); fields are 16 px on phones so iOS doesn't jump-zoom
  viewportFit: 'cover' as const,
  // Browser UI colour follows light/dark mode (matches --bg-app of Chandak Classic).
  // ui-audit-ignore-next-line meta theme-color must be a literal colour
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#F5F6F8' }, { media: '(prefers-color-scheme: dark)', color: '#0F1115' }]
};

export const metadata = {
  title: 'Chandak Workspace',
  description: 'Tasks, tickets, requirements, AMC, fleet and design tracking for Chandak Group',
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
    ],
    apple: [{ url: '/app-icon-gold-apple-180.png', sizes: '180x180', type: 'image/png' }],
    shortcut: '/favicon.ico',
  },
  // Opens full-screen from the iPhone home screen like an app (1 Dec 2026)
  appleWebApp: {
    capable: true,
    title: 'Chandak',
    statusBarStyle: 'default' as const,
  },
  applicationName: 'Chandak Workspace',
  openGraph: {
    title: 'Chandak Workspace',
    description: 'Tasks, tickets, requirements, AMC, fleet and design tracking for Chandak Group',
    images: [{ url: '/Chandak_Group_Official_Logo.png' }],
  },
}

import { ThemeScript } from '@/components/theme/ThemeScript';
import { BootSplash, BootSplashScript } from '@/components/layout/BootSplash';

import { ClientHttpErrorReporter } from "@/components/errors/ClientHttpErrorReporter";
import { DeploymentVersionBanner } from "@/components/errors/DeploymentVersionBanner";
import { InAppHistoryTracker } from "@/components/navigation/InAppHistory";

// Every page in this app depends on the signed-in user, so never serve a page pre-built at build time.
// Pre-built pages from older builds were being served after deploys (Tickets, Requirements, AMC, Trash,
// Masters showed "build-1793…" from late October), so their Server Actions no longer existed on the
// server and every list and save failed. Rendering per request removes that whole class of problem.
export const dynamic = 'force-dynamic'

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${outfit.variable} ${roboto.variable}`}>
      <head>
        <ThemeScript />
        <meta httpEquiv="Cache-Control" content="no-cache, no-store, must-revalidate, max-age=0" />
        <meta httpEquiv="Pragma" content="no-cache" />
        <meta httpEquiv="Expires" content="0" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
        <link rel="icon" type="image/png" href="/chandak-40-icon.png" />
        <link rel="apple-touch-icon" sizes="180x180" href="/app-icon-gold-apple-180.png" />
        <BootSplashScript />
        <link rel="shortcut icon" href="/favicon.ico" />
      </head>
      <body className="bg-background text-foreground min-h-screen antialiased font-sans text-base" suppressHydrationWarning>
        <QueryProvider>
          <PermissionsProvider>
            <ThemeProvider>
              <BootSplash />
              <ClientHttpErrorReporter />
              <DeploymentVersionBanner />
              <ClientSessionManager />
              <AppScreensaver />
              <GlobalAutoRefresh />
              <InAppHistoryTracker />
              <WorkspaceShell>{children}</WorkspaceShell>
              <ToastContainer position="top-center" theme="light" hideProgressBar newestOnTop closeOnClick pauseOnFocusLoss={false} autoClose={4000} />
            </ThemeProvider>
          </PermissionsProvider>
        </QueryProvider>
      </body>
    </html>
  )
}

