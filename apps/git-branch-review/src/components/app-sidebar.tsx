"use client"

import * as React from "react"
import {
  BracesIcon,
  ChevronDownIcon,
  CheckCircle2Icon,
  DatabaseIcon,
  FileArchiveIcon,
  FileAudioIcon,
  FileCode2Icon,
  FileImageIcon,
  FileJsonIcon,
  FileSpreadsheetIcon,
  FileSymlinkIcon,
  FileTextIcon,
  FileVideoIcon,
  GlobeIcon,
  type LucideIcon,
} from "lucide-react"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarInput,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar"

export type ReviewSidebarFile = {
  index: number
  path: string
  additions: number
  deletions: number
  deleted: boolean
  reviewed: boolean
  selected: boolean
}

type AppSidebarProps = React.ComponentProps<typeof Sidebar> & {
  baseBranch: string
  targetBranch: string
  files: ReviewSidebarFile[]
  onSelectFile: (index: number) => void
}

function getFileIcon(path: string): LucideIcon {
  const normalizedPath = path.toLowerCase()
  const fileName = normalizedPath.split("/").pop() || normalizedPath

  if (
    fileName === "dockerfile" ||
    fileName.endsWith(".rb") ||
    fileName.endsWith(".erb") ||
    fileName.endsWith(".rake") ||
    fileName.endsWith(".gemspec") ||
    fileName.endsWith(".js") ||
    fileName.endsWith(".jsx") ||
    fileName.endsWith(".ts") ||
    fileName.endsWith(".tsx") ||
    fileName.endsWith(".py") ||
    fileName.endsWith(".go") ||
    fileName.endsWith(".java") ||
    fileName.endsWith(".php") ||
    fileName.endsWith(".sh")
  ) {
    return FileCode2Icon
  }

  if (
    fileName.endsWith(".json") ||
    fileName.endsWith(".jsonl") ||
    fileName.endsWith(".yaml") ||
    fileName.endsWith(".yml") ||
    fileName.endsWith(".toml")
  ) {
    return FileJsonIcon
  }

  if (
    fileName.endsWith(".sql") ||
    fileName.endsWith(".sqlite") ||
    fileName.endsWith(".db")
  ) {
    return DatabaseIcon
  }

  if (
    fileName.endsWith(".css") ||
    fileName.endsWith(".scss") ||
    fileName.endsWith(".html") ||
    fileName.endsWith(".htm")
  ) {
    return GlobeIcon
  }

  if (
    fileName.endsWith(".md") ||
    fileName.endsWith(".txt") ||
    fileName.endsWith(".log")
  ) {
    return FileTextIcon
  }

  if (
    fileName.endsWith(".csv") ||
    fileName.endsWith(".tsv") ||
    fileName.endsWith(".xlsx")
  ) {
    return FileSpreadsheetIcon
  }

  if (
    fileName.endsWith(".png") ||
    fileName.endsWith(".jpg") ||
    fileName.endsWith(".jpeg") ||
    fileName.endsWith(".gif") ||
    fileName.endsWith(".svg") ||
    fileName.endsWith(".webp")
  ) {
    return FileImageIcon
  }

  if (
    fileName.endsWith(".mp4") ||
    fileName.endsWith(".mov") ||
    fileName.endsWith(".webm")
  ) {
    return FileVideoIcon
  }

  if (
    fileName.endsWith(".mp3") ||
    fileName.endsWith(".wav") ||
    fileName.endsWith(".ogg")
  ) {
    return FileAudioIcon
  }

  if (
    fileName.endsWith(".zip") ||
    fileName.endsWith(".tar") ||
    fileName.endsWith(".gz") ||
    fileName.endsWith(".tgz")
  ) {
    return FileArchiveIcon
  }

  if (
    fileName.endsWith(".lock") ||
    fileName.endsWith(".env") ||
    fileName.includes("schema")
  ) {
    return BracesIcon
  }

  if (fileName.endsWith(".lnk") || fileName.endsWith(".symlink")) {
    return FileSymlinkIcon
  }

  return FileCode2Icon
}

export function AppSidebar({
  baseBranch: _baseBranch,
  targetBranch: _targetBranch,
  files,
  onSelectFile,
  ...props
}: AppSidebarProps) {
  const [query, setQuery] = React.useState("")
  const [view, setView] = React.useState<"all" | "pending" | "reviewed">("all")
  const [sortBy, setSortBy] = React.useState<
    "default" | "name" | "largest-diff" | "most-additions" | "most-deletions"
  >("default")
  const filteredFiles = React.useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()

    const nextFiles = files.filter((file) => {
      if (view === "pending" && file.reviewed) {
        return false
      }

      if (view === "reviewed" && !file.reviewed) {
        return false
      }

      if (!normalizedQuery) {
        return true
      }

      return file.path.toLowerCase().includes(normalizedQuery)
    })

    const sorters = {
      default: (left: ReviewSidebarFile, right: ReviewSidebarFile) =>
        left.index - right.index,
      name: (left: ReviewSidebarFile, right: ReviewSidebarFile) =>
        left.path.localeCompare(right.path),
      "largest-diff": (left: ReviewSidebarFile, right: ReviewSidebarFile) =>
        right.additions +
        right.deletions -
        (left.additions + left.deletions),
      "most-additions": (left: ReviewSidebarFile, right: ReviewSidebarFile) =>
        right.additions - left.additions,
      "most-deletions": (left: ReviewSidebarFile, right: ReviewSidebarFile) =>
        right.deletions - left.deletions,
    } as const

    return [...nextFiles].sort(sorters[sortBy])
  }, [files, query, sortBy, view])

  return (
    <Sidebar variant="inset" {...props}>
      <SidebarContent>
        <SidebarGroup className="border-r border-sidebar-border px-2 pt-2">
          <SidebarGroupLabel className="px-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-sidebar-foreground/45">
            Review Queue
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <div className="px-1 pb-3">
              <SidebarInput
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                placeholder="Filter files"
                className="rounded-lg border-sidebar-border bg-sidebar"
              />
              <label className="mt-2 flex items-center gap-2 rounded-lg border border-sidebar-border bg-sidebar px-3 py-2 text-sm text-sidebar-foreground/65">
                <span className="text-[10px] uppercase tracking-[0.18em] text-sidebar-foreground/45">
                  Sort
                </span>
                <div className="relative w-full">
                  <select
                    value={sortBy}
                    onChange={(event) =>
                      setSortBy(
                        event.currentTarget.value as
                          | "default"
                          | "name"
                          | "largest-diff"
                          | "most-additions"
                          | "most-deletions",
                      )
                    }
                    className="w-full appearance-none border-0 bg-transparent bg-none pr-6 text-sm text-sidebar-foreground shadow-none outline-none [-webkit-appearance:none] [background-image:none]"
                  >
                    <option value="default">Default</option>
                    <option value="name">Name</option>
                    <option value="largest-diff">Largest diff</option>
                    <option value="most-additions">Most additions</option>
                    <option value="most-deletions">Most deletions</option>
                  </select>
                  <ChevronDownIcon
                    className="pointer-events-none absolute top-1/2 right-0 size-4 -translate-y-1/2 text-sidebar-foreground/45"
                    aria-hidden="true"
                  />
                </div>
              </label>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {[
                  { value: "all", label: "All" },
                  { value: "pending", label: "Pending" },
                  { value: "reviewed", label: "Reviewed" },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                      view === option.value
                        ? "border-sidebar-primary/50 bg-sidebar-primary/90 text-sidebar-primary-foreground"
                        : "border-sidebar-border bg-sidebar-accent text-sidebar-foreground/65 hover:bg-sidebar-accent/80"
                    }`}
                    onClick={() =>
                      setView(option.value as "all" | "pending" | "reviewed")
                    }
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <SidebarMenu>
              {filteredFiles.map((file) => (
                <SidebarMenuItem key={file.index}>
                  <SidebarMenuButton
                    isActive={file.selected}
                    tooltip={file.path}
                    onClick={() => onSelectFile(file.index)}
                  >
                    {file.reviewed ? (
                      <CheckCircle2Icon className="text-emerald-500" />
                    ) : (
                      React.createElement(getFileIcon(file.path), {
                        className: "text-sidebar-foreground/75",
                      })
                    )}
                    <span className="min-w-0 flex-1 truncate pr-12">
                      {file.path.split("/").pop() || file.path}
                    </span>
                  </SidebarMenuButton>
                  <SidebarMenuBadge className="right-2 h-auto min-w-0 gap-1.5 px-0 text-[11px]">
                    {file.deleted ? (
                      <span className="rounded border border-rose-500/25 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-rose-300">
                        Deleted
                      </span>
                    ) : null}
                    <span className="text-emerald-400">+{file.additions}</span>
                    <span className="text-rose-400">-{file.deletions}</span>
                  </SidebarMenuBadge>
                </SidebarMenuItem>
              ))}
              {filteredFiles.length === 0 ? (
                <div className="px-3 py-4 text-sm text-sidebar-foreground/50">
                  No files match this view.
                </div>
              ) : null}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
