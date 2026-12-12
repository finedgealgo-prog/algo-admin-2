// PortfolioIcon.tsx
// ─────────────────
// Tree icons: blue outline folders; a folder with open sub folders shows as open.
import { Folder, FolderOpen } from "lucide-react";

export default function PortfolioIcon({ open }: { open?: boolean }) {
  const Icon = open ? FolderOpen : Folder;
  return <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />;
}
