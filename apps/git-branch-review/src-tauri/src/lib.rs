use serde::Serialize;
use std::{
    collections::BTreeSet,
    env,
    path::{Path, PathBuf},
    process::Command,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RepoContext {
    cwd: String,
    repo_root: String,
    current_branch: String,
    branches: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DiffSummary {
    files_changed: usize,
    insertions: usize,
    deletions: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DiffResult {
    base: String,
    target: String,
    diff: String,
    comment: String,
    summary: DiffSummary,
}

#[tauri::command]
fn get_repo_context(repo_path: Option<String>) -> Result<RepoContext, String> {
    let cwd = resolve_requested_path(repo_path)?;
    let repo_root = resolve_repo_root(&cwd)?;
    let current_branch = run_git(
        &repo_root,
        &["branch", "--show-current"],
    )?
    .trim()
    .to_string();

    let branches = list_branches(&repo_root)?;

    Ok(RepoContext {
        cwd: cwd.display().to_string(),
        repo_root: repo_root.display().to_string(),
        current_branch,
        branches,
    })
}

#[tauri::command]
fn compare_branches(
    base: &str,
    target: &str,
    repo_path: Option<String>,
    include_stash: Option<bool>,
    include_working_tree: Option<bool>,
) -> Result<DiffResult, String> {
    let cwd = resolve_requested_path(repo_path)?;
    let repo_root = resolve_repo_root(&cwd)?;
    let base = base.trim();
    let target = target.trim();
    let include_stash = include_stash.unwrap_or(false);
    let include_working_tree = include_working_tree.unwrap_or(false);

    if base.is_empty() || (!include_working_tree && target.is_empty()) {
        return Err("Both branches are required.".to_string());
    }

    verify_ref(&repo_root, base)?;
    let current_branch = run_git(&repo_root, &["branch", "--show-current"])?
        .trim()
        .to_string();

    let (mut diff, mut numstat, mut target_label) = if include_working_tree {
        let branch_label = if current_branch.is_empty() {
            "working tree".to_string()
        } else {
            current_branch.clone()
        };

        (
            run_git(&repo_root, &["diff", "--find-renames", "--find-copies", base])?,
            run_git(&repo_root, &["diff", "--numstat", base])?,
            format!("{branch_label} + local changes"),
        )
    } else {
        verify_ref(&repo_root, target)?;
        let range = format!("{base}...{target}");
        (
            run_git(
                &repo_root,
                &["diff", "--find-renames", "--find-copies", &range],
            )?,
            run_git(&repo_root, &["diff", "--numstat", &range])?,
            target.to_string(),
        )
    };

    if include_stash {
        verify_stash_exists(&repo_root)?;

        let stash_diff = run_git(
            &repo_root,
            &["stash", "show", "-p", "--find-renames", "--find-copies", "stash@{0}"],
        )?;
        let stash_numstat = run_git(&repo_root, &["stash", "show", "--numstat", "stash@{0}"])?;

        if !stash_diff.trim().is_empty() {
            if !diff.trim().is_empty() && !diff.ends_with('\n') {
                diff.push('\n');
            }
            diff.push_str(&stash_diff);
        }

        if !stash_numstat.trim().is_empty() {
            if !numstat.trim().is_empty() && !numstat.ends_with('\n') {
                numstat.push('\n');
            }
            numstat.push_str(&stash_numstat);
        }

        target_label = format!("{target_label} + stash");
    }

    let summary = summarize_numstat(&numstat);
    let comment = build_comment(base, &target_label, &summary, &numstat);

    Ok(DiffResult {
        base: base.to_string(),
        target: target_label,
        diff,
        comment,
        summary,
    })
}

fn current_dir() -> Result<PathBuf, String> {
    env::current_dir()
        .map_err(|error| format!("Unable to read the current working directory: {error}"))
}

fn resolve_requested_path(repo_path: Option<String>) -> Result<PathBuf, String> {
    match repo_path {
        Some(path) if !path.trim().is_empty() => Ok(PathBuf::from(path.trim())),
        _ => current_dir(),
    }
}

fn resolve_repo_root(cwd: &Path) -> Result<PathBuf, String> {
    let repo_root = run_git(cwd, &["rev-parse", "--show-toplevel"])?;
    let trimmed = repo_root.trim();

    if trimmed.is_empty() {
        return Err("Git did not return a repository root.".to_string());
    }

    Ok(PathBuf::from(trimmed))
}

fn list_branches(repo_root: &Path) -> Result<Vec<String>, String> {
    let output = run_git(
        repo_root,
        &["branch", "--all", "--format=%(refname:short)"],
    )?;
    let branches = output
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .filter(|line| !line.contains("HEAD ->"))
        .map(str::to_string)
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect::<Vec<_>>();

    Ok(branches)
}

fn verify_ref(repo_root: &Path, git_ref: &str) -> Result<(), String> {
    run_git(repo_root, &["rev-parse", "--verify", git_ref])?;
    Ok(())
}

fn verify_stash_exists(repo_root: &Path) -> Result<(), String> {
    run_git(repo_root, &["rev-parse", "--verify", "stash@{0}"])?;
    Ok(())
}

fn summarize_numstat(numstat: &str) -> DiffSummary {
    let mut files_changed = 0;
    let mut insertions = 0;
    let mut deletions = 0;

    for line in numstat.lines().filter(|line| !line.trim().is_empty()) {
        let mut parts = line.splitn(3, '\t');
        let added = parts.next().unwrap_or_default();
        let removed = parts.next().unwrap_or_default();

        files_changed += 1;
        insertions += added.parse::<usize>().unwrap_or(0);
        deletions += removed.parse::<usize>().unwrap_or(0);
    }

    DiffSummary {
        files_changed,
        insertions,
        deletions,
    }
}

fn build_comment(base: &str, target: &str, summary: &DiffSummary, numstat: &str) -> String {
    let touched_files = numstat
        .lines()
        .filter_map(|line| line.splitn(3, '\t').nth(2))
        .map(str::trim)
        .filter(|path| !path.is_empty())
        .collect::<Vec<_>>();

    let mut themes = Vec::new();

    if touched_files.iter().any(|path| {
        path.ends_with(".ts")
            || path.ends_with(".tsx")
            || path.ends_with(".js")
            || path.ends_with(".jsx")
            || path.ends_with(".css")
    }) {
        themes.push("frontend code moved");
    }

    if touched_files.iter().any(|path| {
        path.ends_with(".rs") || path.ends_with("Cargo.toml") || path.contains("src-tauri/")
    }) {
        themes.push("desktop backend wiring changed");
    }

    if touched_files.iter().any(|path| {
        path.ends_with("package.json")
            || path.ends_with("package-lock.json")
            || path.ends_with("pnpm-lock.yaml")
    }) {
        themes.push("dependency metadata changed");
    }

    if touched_files
        .iter()
        .any(|path| path.contains("test") || path.contains("__tests__"))
    {
        themes.push("tests were updated");
    }

    let balance = if summary.insertions > summary.deletions * 2 {
        "This looks additive overall."
    } else if summary.deletions > summary.insertions * 2 {
        "This is mostly a removal or simplification pass."
    } else {
        "The change is fairly balanced between additions and removals."
    };

    let risk = if summary.files_changed >= 12 {
        "Risk is spread across many files, so review the patch in slices."
    } else if summary.files_changed >= 5 {
        "There is enough surface area here to review module boundaries closely."
    } else {
        "Scope is narrow enough that the raw diff should be quick to inspect."
    };

    let theme_line = if themes.is_empty() {
        "No obvious file-type pattern stands out from the diff.".to_string()
    } else {
        format!("Main signal: {}.", themes.join(", "))
    };

    format!(
        "Comparing {target} against {base} shows {} changed files, {} insertions, and {} deletions.\n{}\n{}\n{}",
        summary.files_changed, summary.insertions, summary.deletions, theme_line, balance, risk
    )
}

fn run_git(repo_root: &Path, args: &[&str]) -> Result<String, String> {
    let output = Command::new("git")
        .args(args)
        .current_dir(repo_root)
        .output()
        .map_err(|error| format!("Failed to run git {:?}: {error}", args))?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let message = if !stderr.is_empty() { stderr } else { stdout };
        Err(format!("Git command failed for {:?}: {}", args, message))
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            get_repo_context,
            compare_branches
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
