// Loads and checks wayfindr.json. Pure: no Herdr imports, so it runs under node for tests.
import { validOrg, ENV_NAME } from "./providers/azure.js";
import { templateErrors, reviewerErrors } from "./launch.js";
import { columnMapErrors } from "./tasks.js";
import { recentChunks, GH_WATCH, MAX_RECENT_CHUNKS } from "./providers/github.js";

export const PROVIDERS = ["github", "azure", "clickup"];
// A Repo's Checkout mode for a Review: a detached worktree (the default) or the branch in the clone itself.
export const CHECKOUTS = ["worktree", "branch"];
// Wayfindr never stores secrets (ADR 0002). A field whose name ends in one of these is an error,
// except the two that hold a variable's name.
const SECRET_KEY = /(^|_|-)?(token|pat|password|secret|access_?token|api_?key)$/i;
const ENV_KEYS = new Set(["patEnv", "tokenEnv"]);

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string" && v.length > 0;

function findSecrets(value, path, out) {
  if (Array.isArray(value)) value.forEach((v, i) => findSecrets(v, `${path}[${i}]`, out));
  else if (isObj(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY.test(k) && !ENV_KEYS.has(k)) out.push(`${path}.${k}: Wayfindr doesn't store secrets. Sign in with the gh or az CLI, or name an environment variable in patEnv (Azure) or tokenEnv (ClickUp).`);
      findSecrets(v, `${path}.${k}`, out);
    }
  }
}

export function defaultRunner(platform) {
  return platform === "windows" ? "wsl:Ubuntu" : "native";
}

export function validRunner(r) {
  return r === "native" || (typeof r === "string" && /^wsl:\S+$/.test(r));
}

// Watched repos (#101): at most MAX_WATCH names per Account, in the Provider's form.
export const MAX_WATCH = 30;
export const watchError = (where) => `${where}.watch: a list of up to ${MAX_WATCH} "owner/name" (GitHub) or "project/repo" (Azure) names`;
export const watchChunksError = (where) => `${where}.watch: these names need more than ${MAX_RECENT_CHUNKS} searches. Watch fewer repos.`;
// The search text's date: its length is all the chunking needs.
const ANY_DATE = "2000-01-01";

// Whether one name is a watched repo name for the Provider. GitHub's pattern keeps anything else out of the
// search text. Azure: "project/repo", the repo after the last "/", neither part empty.
// A part equal to . or .. is refused: a URL would leave the validated path (D16).
export function validWatchName(provider, name) {
  if (typeof name !== "string") return false;
  const i = name.lastIndexOf("/"), dots = [name.slice(0, i), name.slice(i + 1)].some((part) => part === "." || part === "..");
  if (provider === "github") return GH_WATCH.test(name) && !dots;
  if (provider === "azure") return i > 0 && i < name.length - 1 && !name.startsWith("/") && !name.endsWith("/") && !dots;
  return false;
}

// Why a typed name isn't valid, for the Settings picker.
export const watchNameHint = (provider) => (provider === "azure"
  ? "Azure names look like project/repo: the project, a '/', then the repo."
  : "GitHub names look like owner/name: letters, digits, '-', '.', '_'.");

// The errors of an Account's watch list (none when it is absent). where: the Account's path in the file.
export function watchErrors(a, where) {
  if (a.watch == null) return [];
  if (a.provider === "clickup") return [`${where}.watch: ClickUp has no Pull Requests to watch`];
  const w = a.watch;
  const lower = Array.isArray(w) ? w.map((n) => String(n).toLowerCase()) : [];
  if (!Array.isArray(w) || w.length > MAX_WATCH || !w.every((n) => validWatchName(a.provider, n)) || new Set(lower).size !== lower.length) return [watchError(where)];
  if (a.provider === "github" && isStr(a.login)) {
    const chunks = recentChunks(a.login, w, ANY_DATE);
    if (chunks.length > MAX_RECENT_CHUNKS || chunks.some((c) => c.text.length > 256)) return [watchChunksError(where)];
  }
  return [];
}

function checkProfile(name, p, platform, errors) {
  const at = `profiles.${name}`;
  if (!isObj(p)) { errors.push(`${at}: must be an object`); return null; }
  const runner = p.runner ?? defaultRunner(platform);
  if (!validRunner(runner)) errors.push(`${at}.runner: use "native" or "wsl:<distro>"`);
  // The Herdr machine Launch and Review spaces open on: "" is this computer; absent, Wayfindr picks the
  // machine named after a wsl runner's distro (or "wsl"), else this computer.
  if (p.machine != null && typeof p.machine !== "string") errors.push(`${at}.machine: the Herdr machine the Launch and Review spaces open on, "" for this computer`);
  const machine = typeof p.machine === "string" ? p.machine : null;

  const list = (key) => {
    const v = p[key] ?? [];
    if (!Array.isArray(v)) { errors.push(`${at}.${key}: must be a list`); return []; }
    return v;
  };
  const ids = (items, key) => {
    const seen = new Set();
    items.forEach((it, i) => {
      if (!isObj(it) || !isStr(it.id)) errors.push(`${at}.${key}[${i}]: needs an "id"`);
      else if (seen.has(it.id)) errors.push(`${at}.${key}: "${it.id}" is used twice`);
      else seen.add(it.id);
    });
    return seen;
  };

  const accounts = list("accounts"), repos = list("repos"), boards = list("boards");
  const accountIds = ids(accounts, "accounts"), repoIds = ids(repos, "repos");
  ids(boards, "boards");

  accounts.forEach((a, i) => {
    if (!isObj(a)) return;
    const where = `${at}.accounts[${i}]`;
    if (!PROVIDERS.includes(a.provider)) errors.push(`${where}.provider: use one of ${PROVIDERS.join(", ")}`);
    if (a.provider === "github" && !isStr(a.login)) errors.push(`${where}.login: the gh account name`);
    if (a.provider === "azure") {
      if (!validOrg(a.org)) errors.push(`${where}.org: the organization URL, e.g. https://dev.azure.com/<org>`);
      if (a.projects != null && (!Array.isArray(a.projects) || !a.projects.every(isStr))) errors.push(`${where}.projects: a list of project names`);
      if (a.patEnv != null && !(isStr(a.patEnv) && ENV_NAME.test(a.patEnv))) errors.push(`${where}.patEnv: must be an environment variable name in upper case, e.g. AZURE_DEVOPS_PAT`);
    }
    if (a.provider === "clickup" && a.tokenEnv != null && !(isStr(a.tokenEnv) && ENV_NAME.test(a.tokenEnv))) {
      errors.push(`${where}.tokenEnv: must be an environment variable name in upper case, e.g. CLICKUP_API_TOKEN`);
    }
    errors.push(...watchErrors(a, where));
    if (a.prRepos != null) {
      const f = a.prRepos, names = (v) => v == null || (Array.isArray(v) && v.every((r) => isStr(r) && r.includes("/")));
      if (!isObj(f) || (f.mode != null && !["all", "selected", "ignored"].includes(f.mode)) || !names(f.selected) || !names(f.ignored)) {
        errors.push(`${where}.prRepos: { "mode": "all" | "selected" | "ignored", "selected": [...], "ignored": [...] } with "owner/name" (GitHub) or "project/repo" (Azure) names`);
      }
    }
  });
  repos.forEach((r, i) => {
    if (!isObj(r)) return;
    if (!isStr(r.path)) errors.push(`${at}.repos[${i}].path: the local clone's folder`);
    if (r.prRepo != null && !(isStr(r.prRepo) && r.prRepo.includes("/"))) errors.push(`${at}.repos[${i}].prRepo: the Pull Request repo it clones, "owner/name" or "project/repo"`);
    if (r.checkout != null && !CHECKOUTS.includes(r.checkout)) errors.push(`${at}.repos[${i}].checkout: "worktree" (a detached worktree, the default) or "branch" (the branch in the clone itself)`);
    if (r.worktrees != null && !isStr(r.worktrees)) errors.push(`${at}.repos[${i}].worktrees: "wranglr" (Wranglr's rule for the Repo, the default), "herdr" (Herdr's worktrees folder), "beside" (next to the clone) or a folder`);
    errors.push(...templateErrors(r.review, `${at}.repos[${i}].review`));
  });
  boards.forEach((b, i) => {
    if (!isObj(b)) return;
    const where = `${at}.boards[${i}]`;
    if (!accountIds.has(b.account)) errors.push(`${where}.account: no account "${b.account}" in this profile`);
    if (!isObj(b.ref)) errors.push(`${where}.ref: must be an object`);
    else if (accounts.find((a) => a?.id === b.account)?.provider === "azure" && !(isStr(b.ref.project) && isStr(b.ref.team))) {
      errors.push(`${where}.ref: an Azure Board needs "project" and "team" (and optionally "board")`);
    } else if (accounts.find((a) => a?.id === b.account)?.provider === "clickup" && !isStr(b.ref.list)) {
      errors.push(`${where}.ref: a ClickUp Board needs "list" (the List's id)`);
    }
    for (const r of b.repos ?? []) if (!repoIds.has(r)) errors.push(`${where}.repos: no repo "${r}" in this profile`);
    if (b.trackedStatuses != null && (!Array.isArray(b.trackedStatuses) || !b.trackedStatuses.every(isStr))) {
      errors.push(`${where}.trackedStatuses: a list of state names, or null`);
    }
    errors.push(...templateErrors(b.launch, `${where}.launch`)); // launch.handoff (#59 D7): text or a list of lines
    // Phase to column (#58 D1). Names are checked against the Board's real columns when it loads, not here.
    errors.push(...columnMapErrors(b.columns, `${where}.columns`));
  });
  const n = p.notifications ?? {};
  if (!isObj(n) || (n.enabled != null && typeof n.enabled !== "boolean") || (n.minutes != null && !(Number.isInteger(n.minutes) && n.minutes >= 1 && n.minutes <= 60)) || (n.newPullRequests != null && typeof n.newPullRequests !== "boolean")) {
    errors.push(`${at}.notifications: { "enabled": true | false, "minutes": 1..60, "newPullRequests": true | false }`);
  }
  const notifications = { enabled: isObj(n) && typeof n.enabled === "boolean" ? n.enabled : true, minutes: isObj(n) && Number.isInteger(n.minutes) && n.minutes >= 1 && n.minutes <= 60 ? n.minutes : 5,
    newPullRequests: isObj(n) && typeof n.newPullRequests === "boolean" ? n.newPullRequests : true }; // New Pull Request toasts (#102)
  // Each Repo carries its Checkout mode, "worktree" by default, and its Worktree Placement, "wranglr" (Wranglr's rule) by default.
  const withCheckout = repos.map((r) => (isObj(r) ? { ...r, checkout: r.checkout ?? "worktree", worktrees: r.worktrees ?? "wranglr" } : r));
  return { name, runner, machine, accounts, repos: withCheckout, boards, notifications };
}

// Returns { config, profile, errors }. `profile` is the active one, normalized; null when errors.
export function parseConfig(text, platform) {
  let raw;
  try { raw = JSON.parse(text); } catch (e) {
    return { config: null, profile: null, errors: [`Not valid JSON: ${e.message}`] };
  }
  const errors = [];
  if (!isObj(raw)) return { config: null, profile: null, errors: ["The file must hold a JSON object"] };
  findSecrets(raw, "$", errors);
  if (raw.vimKeys != null && typeof raw.vimKeys !== "boolean") errors.push("vimKeys: true or false (j/k/h/l, q, ? and letters as keys)");
  if (!isObj(raw.profiles) || Object.keys(raw.profiles).length === 0) {
    errors.push("profiles: add at least one profile");
    return { config: raw, profile: null, errors };
  }
  const profiles = {};
  for (const [name, p] of Object.entries(raw.profiles)) profiles[name] = checkProfile(name, p, platform, errors);
  const active = raw.activeProfile ?? Object.keys(raw.profiles)[0];
  if (!profiles[active]) errors.push(`activeProfile: no profile "${active}"`);
  if (raw.templates != null && !isObj(raw.templates)) errors.push("templates: must be an object");
  else {
    // templates.launch.handoff (#59 D7): text or a list of lines, else an error naming the field (templateErrors).
    for (const k of ["launch", "review"]) errors.push(...templateErrors(raw.templates?.[k], `templates.${k}`));
    errors.push(...reviewerErrors(raw.templates?.reviewers, "templates.reviewers")); // the review board (#57 D4)
  }
  return { config: raw, profile: errors.length ? null : profiles[active], profileNames: Object.keys(profiles), templates: isObj(raw.templates) ? raw.templates : {}, vimKeys: raw.vimKeys === true, errors };
}
