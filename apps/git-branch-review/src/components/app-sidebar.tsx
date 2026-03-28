"use client"

import * as React from "react"
import {
  CheckCircle2Icon,
  FileCode2Icon,
  GitBranchIcon,
  SearchIcon,
} from "lucide-react"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
} from "@/components/ui/sidebar"

export type ReviewSidebarFile = {
  index: number
  path: string
  additions: number
  deletions: number
  reviewed: boolean
  selected: boolean
}

type AppSidebarProps = React.ComponentProps<typeof Sidebar> & {
  baseBranch: string
  targetBranch: string
  files: ReviewSidebarFile[]
  reviewedCount: number
  onSelectFile: (index: number) => void
}

export function AppSidebar({
  baseBranch,
  targetBranch,
  files,
  reviewedCount,
  onSelectFile,
  ...props
}: AppSidebarProps) {
  const [query, setQuery] = React.useState("")
  const [view, setView] = React.useState<"all" | "pending" | "reviewed">("all")
  const pendingCount = files.length - reviewedCount
  const filteredFiles = React.useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()

    return files.filter((file) => {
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
  }, [files, query, view])

  return (
    <Sidebar variant="inset" {...props}>
      <SidebarHeader className="gap-3 px-3 py-4">
        <div className="flex items-center gap-3 rounded-xl border border-sidebar-border bg-sidebar px-3 py-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
            <GitBranchIcon className="size-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">Git Branch Review</p>
            <p className="truncate text-xs text-sidebar-foreground/60">
              {baseBranch} to {targetBranch}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-sidebar-border bg-sidebar-accent px-3 py-2">
            <p className="text-[11px] uppercase tracking-[0.18em] text-sidebar-foreground/45">
              Scope
            </p>
            <p className="mt-1 text-lg font-semibold">{files.length}</p>
            <p className="text-xs text-sidebar-foreground/55">changed files</p>
          </div>
          <div className="rounded-lg border border-sidebar-border bg-sidebar-accent px-3 py-2">
            <p className="text-[11px] uppercase tracking-[0.18em] text-sidebar-foreground/45">
              Progress
            </p>
            <p className="mt-1 text-lg font-semibold">
              {reviewedCount}/{files.length || 0}
            </p>
            <p className="text-xs text-sidebar-foreground/55">{pendingCount} left</p>
          </div>
        </div>
      </SidebarHeader>
      <SidebarSeparator />
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Review Queue</SidebarGroupLabel>
          <SidebarGroupContent>
            <div className="px-2 pb-3">
              <label className="flex items-center gap-2 rounded-lg border border-sidebar-border bg-sidebar px-3 py-2 text-sm text-sidebar-foreground/65">
                <SearchIcon className="size-4 shrink-0" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  placeholder="Filter files"
                  className="w-full border-0 bg-transparent text-sm text-sidebar-foreground outline-none placeholder:text-sidebar-foreground/35"
                />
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
                      <FileCode2Icon />
                    )}
                    <span>{file.path.split("/").pop() || file.path}</span>
                  </SidebarMenuButton>
                  <SidebarMenuBadge>
                    +{file.additions} -{file.deletions}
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
