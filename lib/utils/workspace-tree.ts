export interface WorkspaceNodeLike {
  id: string;
  parent_workspace_id?: string | null;
  name?: string | null;
  workspace_name?: string | null;
  code?: string | null;
  workspace_code?: string | null;
}

export interface SubWorkspaceTreeOption {
  id: string;
  label: string;
  parentId: string;
  rootId: string | null;
  depth: number;
  parentName?: string;
  sublabel?: string;
}

function resolveName(w: WorkspaceNodeLike | null | undefined): string {
  if (!w) return "";
  return String(w.workspace_name || w.name || w.workspace_code || w.code || "").trim();
}

function resolveCode(w: WorkspaceNodeLike | null | undefined): string {
  if (!w) return "";
  return String(w.workspace_code || w.code || "").trim();
}

/**
 * Builds a cycle-safe, arbitrary-depth lookup index over workspace/sub-workspace nodes.
 */
export function buildWorkspaceTreeIndex<T extends WorkspaceNodeLike>(workspaces: T[]) {
  const byId = new Map<string, T>();
  const childrenMap = new Map<string, T[]>();

  for (const w of workspaces || []) {
    if (!w || !w.id) continue;
    byId.set(w.id, w);
  }

  for (const w of byId.values()) {
    if (w.parent_workspace_id) {
      const list = childrenMap.get(w.parent_workspace_id) || [];
      list.push(w);
      childrenMap.set(w.parent_workspace_id, list);
    }
  }

  for (const list of childrenMap.values()) {
    list.sort((a, b) => resolveName(a).localeCompare(resolveName(b)));
  }

  const getAncestorChainTopDown = (wsId: string | null | undefined): T[] => {
    if (!wsId) return [];
    const chain: T[] = [];
    const visited = new Set<string>();
    let cur = byId.get(wsId);
    while (cur && !visited.has(cur.id)) {
      visited.add(cur.id);
      chain.unshift(cur);
      if (!cur.parent_workspace_id) break;
      cur = byId.get(cur.parent_workspace_id);
    }
    return chain;
  };

  const getRoot = (wsId: string | null | undefined): T | null => {
    const chain = getAncestorChainTopDown(wsId);
    return chain.length > 0 ? chain[0] : null;
  };

  const getAncestorIds = (wsId: string | null | undefined): string[] => {
    return getAncestorChainTopDown(wsId).map((w) => w.id);
  };

  const getDescendantIds = (wsId: string | null | undefined): string[] => {
    if (!wsId) return [];
    const out: string[] = [];
    const visited = new Set<string>([wsId]);
    const queue: T[] = [...(childrenMap.get(wsId) || [])];
    while (queue.length > 0) {
      const node = queue.shift()!;
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      out.push(node.id);
      const kids = childrenMap.get(node.id);
      if (kids && kids.length > 0) queue.push(...kids);
    }
    return out;
  };

  const expandSelectedIds = (selectedIds: string[]): Set<string> => {
    const expanded = new Set<string>();
    for (const id of selectedIds) {
      if (!id) continue;
      expanded.add(id);
      for (const descId of getDescendantIds(id)) {
        expanded.add(descId);
      }
    }
    return expanded;
  };

  const getSubWorkspaceChain = (wsId: string | null | undefined): T[] => {
    const chain = getAncestorChainTopDown(wsId);
    if (chain.length <= 1) return [];
    return chain.slice(1);
  };

  const getSubWorkspacePath = (wsId: string | null | undefined, separator = " \u203a "): string => {
    const subChain = getSubWorkspaceChain(wsId);
    if (subChain.length === 0) return "";
    return subChain.map((n) => resolveName(n)).filter(Boolean).join(separator);
  };

  const getRootWorkspaces = (): T[] => {
    return Array.from(byId.values())
      .filter((w) => !w.parent_workspace_id)
      .sort((a, b) => resolveName(a).localeCompare(resolveName(b)));
  };

  /**
   * Returns sub-workspaces across ALL depths in DFS pre-order under each active root.
   * When activeRootIds is provided and non-empty, only descendants of those roots are included.
   */
  const buildSubWorkspaceTreeOptions = (activeRootIds?: string[]): SubWorkspaceTreeOption[] => {
    const roots = getRootWorkspaces();
    const rootFilter = activeRootIds && activeRootIds.length > 0 ? new Set(activeRootIds) : null;
    const targetRoots = rootFilter ? roots.filter((r) => rootFilter.has(r.id)) : roots;

    const result: SubWorkspaceTreeOption[] = [];
    const visited = new Set<string>();

    const walkChildren = (parentNode: T, rootId: string | null, depth: number) => {
      const kids = childrenMap.get(parentNode.id) || [];
      const parentName = resolveName(parentNode);
      for (const child of kids) {
        if (visited.has(child.id)) continue;
        visited.add(child.id);
        const childLabel = resolveName(child) || "Sub-workspace";
        const nestedCount = (childrenMap.get(child.id) || []).length;
        const prefix = depth > 0 ? `${"\u21b3 ".repeat(depth)}` : "";
        result.push({
          id: child.id,
          label: `${prefix}${childLabel}`,
          parentId: child.parent_workspace_id || parentNode.id,
          rootId,
          depth,
          parentName,
          sublabel:
            nestedCount > 0
              ? `(${parentName} \u00b7 ${nestedCount} nested)`
              : parentName
              ? `(${parentName})`
              : undefined,
        });
        walkChildren(child, rootId, depth + 1);
      }
    };

    for (const root of targetRoots) {
      walkChildren(root, root.id, 0);
    }

    // Fallback for orphan sub-workspaces whose root is not visible in `workspaces`
    if (!rootFilter) {
      const remaining = Array.from(byId.values())
        .filter((w) => w.parent_workspace_id && !visited.has(w.id))
        .sort((a, b) => resolveName(a).localeCompare(resolveName(b)));
      for (const node of remaining) {
        if (visited.has(node.id)) continue;
        visited.add(node.id);
        const parent = node.parent_workspace_id ? byId.get(node.parent_workspace_id) : undefined;
        const root = getRoot(node.id);
        const parentName = resolveName(parent);
        const nestedCount = (childrenMap.get(node.id) || []).length;
        result.push({
          id: node.id,
          label: resolveName(node) || "Sub-workspace",
          parentId: node.parent_workspace_id!,
          rootId: root?.id || node.parent_workspace_id || null,
          depth: 0,
          parentName,
          sublabel:
            nestedCount > 0
              ? parentName
                ? `(${parentName} \u00b7 ${nestedCount} nested)`
                : `(${nestedCount} nested)`
              : parentName
              ? `(${parentName})`
              : undefined,
        });
        walkChildren(node, root?.id || null, 1);
      }
    }

    return result;
  };

  return {
    byId,
    childrenMap,
    getName: resolveName,
    getCode: resolveCode,
    getRoot,
    getAncestorIds,
    getDescendantIds,
    expandSelectedIds,
    getSubWorkspaceChain,
    getSubWorkspacePath,
    getRootWorkspaces,
    buildSubWorkspaceTreeOptions,
  };
}
