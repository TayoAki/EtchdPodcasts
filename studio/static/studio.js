const $ = (id) => document.getElementById(id);
let state = {};
let mode = "login";
let timer;
let poll;
let generation = 0;

function notify(message) {
  const notice = $("notice");
  const parent = document.querySelector("dialog[open]") || document.body;
  parent.append(notice);
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (notice.hidden = true), 5500);
}

async function api(path, method = "GET", body) {
  const headers = { "X-Studio": "1" };
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const response = await fetch("/api/" + path, { method, headers, body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(data.error || "Request failed. Please try again.");
  return data;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function projectCard(project) {
  const card = element("article");
  card.id = "job-" + project.id;
  card.dataset.status = project.status;
  const row = element("div", "", "row");
  row.append(element("strong", project.name), element("small", project.status));
  card.append(row);
  if (project.error)
    card.append(element("p", project.error + " Credit restored."));
  if (["Ready", "Failed"].includes(project.status)) {
    const remove = element("button", "Delete");
    remove.onclick = async () => {
      if (!confirm("Delete this project and all its clips?")) return;
      try {
        await api("projects/" + project.id, "DELETE");
        await refresh();
      } catch (err) {
        notify(err.message);
      }
    };
    row.append(remove);
  }
  const clips = element("div", "", "clips");
  project.clips.forEach((clip, index) => {
    const base = "/api/projects/" + project.id + "/" + index;
    const box = element("div");
    const player = element("video");
    player.controls = true;
    player.playsInline = true;
    player.preload = "metadata";
    player.src = base + ".mp4";
    box.append(
      player,
      element(
        "small",
        "Clip " +
          (index + 1) +
          " · " +
          Math.round(clip.end - clip.start) +
          " sec",
      ),
    );
    box.append(
      element(
        "p",
        clip.text
          ? clip.text.slice(0, 100) + (clip.text.length > 100 ? "…" : "")
          : "No speech detected",
      ),
    );
    for (const ext of clip.subtitles ? ["mp4", "srt"] : ["mp4"]) {
      const link = element(
        "a",
        ext === "mp4" ? "Download MP4" : "SRT",
        "download",
      );
      link.href = base + "." + ext + "?download";
      box.append(link);
    }
    clips.append(box);
  });
  card.append(clips);
  return card;
}

async function refresh() {
  clearTimeout(poll);
  const request = ++generation;
  const next = await api("studio");
  if (request !== generation) return;
  state = next;
  $("account").textContent = state.email ? "Account" : "Sign in";
  $("credits").hidden = !state.email;
  const balance =
    state.credits + " episode credit" + (state.credits === 1 ? "" : "s");
  $("credits").textContent = balance;
  $("email").textContent = state.email || "";
  $("balance").textContent =
    balance + (state.billing ? "" : " · Checkout unavailable in this preview");
  $("buy").hidden = !state.billing;
  $("cost").textContent =
    "Up to 3 clips · " +
    (state.email ? "1 credit per episode" : "First episode free");
  const projects = $("projects");
  const ids = new Set(state.projects.map((p) => "job-" + p.id));
  for (const node of [...projects.children])
    if (!ids.has(node.id)) node.remove();
  if (!ids.size)
    projects.append(
      element(
        "div",
        state.email
          ? "Your clips will appear here."
          : "Sign in to see your saved clips.",
        "empty",
      ),
    );
  for (const project of [...state.projects].reverse()) {
    const previous = $("job-" + project.id);
    if (!previous) projects.prepend(projectCard(project));
    else if (previous.dataset.status !== project.status)
      previous.replaceWith(projectCard(project));
  }
  if (state.projects.some((p) => !["Ready", "Failed"].includes(p.status))) {
    poll = setTimeout(load, 2500);
  }
}

function load() {
  refresh().catch((err) => {
    notify(err.message);
    poll = setTimeout(load, 5000);
  });
}

function authMode(register) {
  mode = register ? "register" : "login";
  $("title").textContent = $("submit").textContent = register
    ? "Create account"
    : "Sign in";
  $("auth").elements.password.autocomplete = register
    ? "new-password"
    : "current-password";
  $("switch").textContent = register
    ? "Already registered? Sign in"
    : "Create a free account";
}

$("switch").onclick = () => authMode(mode === "login");
$("credits").onclick = $("account").onclick = () => {
  authMode(false);
  $(state.email ? "profile" : "access").showModal();
};
for (const button of document.querySelectorAll(".close")) {
  button.onclick = () => button.closest("dialog").close();
}

$("auth").onsubmit = async (event) => {
  event.preventDefault();
  $("submit").disabled = true;
  try {
    await api(
      "auth/" + mode,
      "POST",
      Object.fromEntries(new FormData($("auth"))),
    );
    $("auth").reset();
    $("access").close();
    await refresh();
    if ($("video").files.length)
      notify("Signed in. Select Generate clips to start.");
  } catch (err) {
    notify(err.message);
  } finally {
    $("submit").disabled = false;
  }
};
$("logout").onclick = async () => {
  try {
    await api("auth/logout", "POST");
    location.replace("/");
  } catch (err) {
    notify(err.message);
  }
};
$("buy").onclick = async () => {
  $("buy").disabled = true;
  try {
    location.assign((await api("checkout", "POST")).url);
  } catch (err) {
    notify(err.message);
    $("buy").disabled = false;
  }
};

function selected() {
  const file = $("video").files[0];
  $("filename").textContent = file ? file.name : "Drop your video here";
  $("detail").textContent = file
    ? (file.size / 1048576).toFixed(1) + " MB"
    : "MP4, MOV, WebM or MKV · Up to 1 GB, 2 hours";
  $("browse").textContent = file ? "Change video" : "Browse files";
}
$("video").onchange = selected;
$("drop").ondragover = (event) => {
  event.preventDefault();
  $("drop").classList.add("active");
};
$("drop").ondragleave = () => $("drop").classList.remove("active");
$("drop").ondrop = (event) => {
  event.preventDefault();
  $("drop").classList.remove("active");
  if (event.dataTransfer.files.length !== 1)
    return notify("Choose one video at a time.");
  $("video").files = event.dataTransfer.files;
  selected();
};

$("studio").onsubmit = async (event) => {
  event.preventDefault();
  if ($("video").files[0].size >= 1024 ** 3)
    return notify("Choose a video under 1 GB.");
  if (!state.email) {
    authMode(true);
    return $("access").showModal();
  }
  if (!state.credits) return $("profile").showModal();
  const button = $("create");
  button.disabled = true;
  button.textContent = "Uploading…";
  try {
    await api("projects", "POST", new FormData($("studio")));
    $("video").value = "";
    selected();
    await refresh();
    $("library").scrollIntoView({ behavior: "smooth" });
  } catch (err) {
    notify(err.message);
    load();
  } finally {
    button.disabled = false;
    button.textContent = "Generate clips →";
  }
};

for (let i = 0; i < 48; i++) {
  const bar = element("i");
  bar.style.height =
    5 + Math.abs(Math.sin(i * 0.24) * Math.cos(i * 0.65)) * 74 + "px";
  document.querySelector(".wave").append(bar);
}
if (location.search === "?paid=1") {
  notify("Checkout complete. Credits appear after payment confirmation.");
  history.replaceState(null, "", "/");
  setTimeout(load, 4000);
}
load();
