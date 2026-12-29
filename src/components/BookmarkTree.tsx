import { useState } from 'react';
import { ChevronRight, ChevronDown, Folder, Link } from 'lucide-react';
import type { BookmarkNode } from '../types';

interface BookmarkTreeProps {
  nodes: BookmarkNode[];
  onSelect?: (node: BookmarkNode) => void;
  selectedIds?: string[];
}

interface TreeNodeProps {
  node: BookmarkNode;
  depth: number;
  onSelect?: (node: BookmarkNode) => void;
  selectedIds: string[];
}

function TreeNode({ node, depth, onSelect, selectedIds }: TreeNodeProps) {
  const [expanded, setExpanded] = useState(depth < 2);
  const hasChildren = node.children && node.children.length > 0;
  const isSelected = selectedIds.includes(node.id);

  const handleClick = () => {
    if (hasChildren) {
      setExpanded(!expanded);
    }
    onSelect?.(node);
  };

  // 跳过根节点
  if (node.id === '0') {
    return (
      <>
        {node.children?.map((child) => (
          <TreeNode
            key={child.id}
            node={child}
            depth={depth}
            onSelect={onSelect}
            selectedIds={selectedIds}
          />
        ))}
      </>
    );
  }

  return (
    <div>
      <div
        className={`flex items-center gap-2 py-2 px-3 rounded-lg cursor-pointer transition-colors ${
          isSelected ? 'bg-blue-100 text-blue-700' : 'hover:bg-gray-100'
        }`}
        style={{ paddingLeft: `${depth * 16 + 12}px` }}
        onClick={handleClick}
      >
        {hasChildren ? (
          expanded ? (
            <ChevronDown size={16} className="text-gray-400" />
          ) : (
            <ChevronRight size={16} className="text-gray-400" />
          )
        ) : (
          <span className="w-4" />
        )}

        {node.url ? (
          <Link size={16} className="text-blue-500 flex-shrink-0" />
        ) : (
          <Folder size={16} className="text-yellow-500 flex-shrink-0" />
        )}

        <span className="truncate text-sm">{node.title}</span>
      </div>

      {hasChildren && expanded && (
        <div>
          {node.children!.map((child) => (
            <TreeNode
              key={child.id}
              node={child}
              depth={depth + 1}
              onSelect={onSelect}
              selectedIds={selectedIds}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function BookmarkTree({ nodes, onSelect, selectedIds = [] }: BookmarkTreeProps) {
  return (
    <div className="border border-gray-200 rounded-xl overflow-hidden bg-white">
      <div className="max-h-[600px] overflow-auto">
        {nodes.map((node) => (
          <TreeNode
            key={node.id}
            node={node}
            depth={0}
            onSelect={onSelect}
            selectedIds={selectedIds}
          />
        ))}
      </div>
    </div>
  );
}
