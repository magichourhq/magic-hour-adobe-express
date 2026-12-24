import { DesignVideo } from "@magichourhq/editor-kit";
import "./style.css";

type AccountInfo = {
  tier?: string;
  credits?: number;
};

function friendlyHttpError(status: number): string {
  if (status === 401)
    return "Your Magic Hour API key was rejected. Disconnect and enter a valid key from Developer Hub.";
  if (status === 402)
    return "Your Magic Hour account does not have enough credits or plan access for this generation. Check your balance or add credits at magichour.ai/pricing.";
  if (status === 403)
    return "Your Magic Hour account does not have access to this setting. Check your plan limits at magichour.ai/pricing.";
  if (status === 429)
    return "Magic Hour rate limit reached. Wait a moment and try again.";
  if (status >= 500)
    return "Magic Hour is temporarily unavailable. Wait a moment and try again.";
  return `Magic Hour could not complete this request (HTTP ${status}). Check your settings and try again.`;
}

function formatPlanTier(tier?: string): string {
  if (!tier) return "Account";
  return tier.charAt(0).toUpperCase() + tier.slice(1);
}

export function mountPanel(host: DesignVideo.EditorHost, requireGenerationConsent = false) {
  const root = document.getElementById("root")!;
  root.innerHTML = `<main class="panel"><header><span class="brand">MAGIC HOUR</span><h1>Bring your images to life</h1><p>Create a short video for your design.</p></header>
  <label>Magic Hour API key<input id="key" type="password" autocomplete="off" spellcheck="false" placeholder="Enter your API key"></label>
  <button id="connect" class="secondary">Connect account</button>
  <p id="connection" class="hint" role="status" aria-live="polite">Not connected. Enter your API key and connect to verify it.</p>
  <p class="hint">Your key stays in this session only. This add-on has no separate fee; generations use credits from your Magic Hour account.</p>
  <details><summary>How Magic Hour credits work</summary><p class="hint">Video generations spend credits based on duration and resolution. Starter credits and account rewards may be available on new accounts; connect above to see your current balance. Add credits anytime with a subscription, one-time credit pack, or Auto Reload; unused prepaid credits never expire. Choose 480p to use fewer credits or if 720p is unavailable. <a href="https://magichour.ai/pricing" target="_blank" rel="noreferrer">View plans and credit packs</a> or read the <a href="https://docs.magichour.ai/billing/overview" target="_blank" rel="noreferrer">API billing overview</a>.</p></details>
  <section aria-label="Starting image"><button id="selection" class="secondary"></button><label class="file-label">Or upload an image<input id="file" type="file" accept="image/png,image/jpeg,image/webp"></label>
  <div id="source" hidden><img id="source-preview" alt="Starting image" draggable="false"><p id="source-name"></p><button id="remove" class="quiet">Remove image</button></div></section>
  <label>Motion or creative brief<textarea id="prompt" rows="3" maxlength="10000" placeholder="A gentle camera push in. Keep the product steady and the background calm."></textarea></label>
  <div class="fields"><label>Duration<select id="duration"><option value="1">1 second</option><option value="3">3 seconds</option><option value="5" selected>5 seconds</option><option value="10">10 seconds</option></select></label><label>Resolution<select id="resolution"><option>480p</option><option>720p</option></select></label></div>
  <label id="ratio-label">Aspect ratio<select id="ratio"><option value="16:9">Landscape · 16:9</option><option value="1:1">Square · 1:1</option><option value="9:16">Portrait · 9:16</option></select></label>
  <p class="hint">LTX 2.5 · muted video. Image inputs keep their original aspect ratio. Loop playback does not guarantee a seamless visual loop.</p>
  ${requireGenerationConsent ? `<label class="hint" style="display:block"><input id="consent" type="checkbox" required style="width:auto;margin-right:8px">I agree to send my prompt and chosen image, if any, to Magic Hour for AI video generation. Magic Hour credits apply.</label><p class="hint"><a href="https://magichour.ai/privacy-policy" target="_blank" rel="noreferrer">Magic Hour Privacy Policy</a></p>` : ""}
  <button id="generate">Generate video</button><button id="stop" class="secondary" hidden>Stop waiting</button>
  <p id="status" role="status" aria-live="polite"></p>
  <section id="result" hidden aria-label="Generated video"><video id="video" controls muted loop playsinline draggable="false"></video><button id="insert">Add video to design</button></section>
  <details id="recovery"><summary>Resume an existing generation</summary><label>Video project ID<input id="project" autocomplete="off" spellcheck="false"></label><button id="resume" class="secondary">Resume generation</button><p class="hint">Retrieves the existing project without another generation charge. Stop waiting leaves the server job running.</p></details>
  <button id="reset" class="quiet" hidden>New generation</button>
  <footer><a href="https://magichour.ai/developer?tab=api-keys&utm_source=design-integration&utm_medium=integration" target="_blank" rel="noreferrer">Get API key</a><a href="https://docs.magichour.ai/pricing" target="_blank" rel="noreferrer">API pricing</a><a href="https://magichour.ai/privacy-policy" target="_blank" rel="noreferrer">Privacy</a><a href="mailto:support@magichour.ai">Support</a></footer>
  <p class="hint">Your prompt and chosen image go to Magic Hour. The finished video is copied into your design when you click Add.</p></main>`;
  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const key = el<HTMLInputElement>("key"),
    fileInput = el<HTMLInputElement>("file"),
    prompt = el<HTMLTextAreaElement>("prompt"),
    project = el<HTMLInputElement>("project"),
    connectButton = el<HTMLButtonElement>("connect"),
    connectionEl = el<HTMLParagraphElement>("connection");
  el("selection").textContent = host.selectionLabel;
  el("selection").hidden = !host.captureImage;

  let connected = false,
    connecting = false,
    connectionError = false,
    connectionMessage = "Not connected. Enter your API key and connect to verify it.",
    connectionAbort: AbortController | undefined;

  const panel = new DesignVideo.VideoPanel(host, {
    fetch: (input, init) => {
      const headers = new Headers(init?.headers);
      if (String(input).startsWith("https://api.magichour.ai/v1/") && headers.has("Authorization")) {
        headers.set("X-MagicHour-Source", "adobe-express");
        init = { ...init, headers };
      }
      return fetch(input, init);
    },
    formatMessage: (descriptor, values) => {
      if (descriptor.id === "PrdpnS" && values?.status !== undefined) {
        const status = Number(values.status);
        if (status === 401 && connected) {
          connected = false;
          connectionError = true;
          connectionMessage = "Connection expired. Enter a valid Magic Hour API key and reconnect.";
        }
        if (Number.isFinite(status)) return friendlyHttpError(status);
      }
      return descriptor.defaultMessage.replace(/\{(\w+)\}/g, (placeholder, name) =>
        String(values?.[name] ?? placeholder)
      );
    },
  });

  let source: Blob | undefined,
    result: Blob | undefined,
    sourceUrl = "",
    resultUrl = "";

  const render = () => {
    const s = panel.state;
    const busy = s.busy || connecting;
    key.disabled = busy || connected;
    connectButton.disabled = busy || (!connected && !key.value.trim());
    connectButton.textContent = connecting
      ? "Connecting…"
      : connected
        ? "Disconnect account"
        : "Connect account";
    connectionEl.textContent = connectionMessage;
    connectionEl.className = `hint${connectionError ? " error" : connected ? " connected" : ""}`;
    for (const id of [
      "selection",
      "file",
      "remove",
      "prompt",
      "duration",
      "resolution",
      "ratio",
      "project",
      "reset",
      "resume",
      "insert",
    ])
      el<HTMLInputElement>(id).disabled = busy;
    el<HTMLButtonElement>("generate").disabled = !connected || !s.ready || busy || !!s.savedId;
    el<HTMLButtonElement>("resume").disabled = !connected || busy;
    el<HTMLButtonElement>("insert").disabled = busy || !s.result;
    el("stop").hidden = !s.busy;
    el("reset").hidden = !s.savedId;
    el("source").hidden = !s.source;
    el("result").hidden = !s.result;
    el("ratio-label").hidden = !!s.source;
    el("status").textContent = s.message;
    el("status").className = s.error ? "error" : "";
    if (s.savedId && document.activeElement !== project) project.value = s.savedId;
    if (source !== s.source?.blob) {
      if (fileInput.files?.[0] !== s.source?.blob) fileInput.value = "";
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
      source = s.source?.blob;
      sourceUrl = source ? URL.createObjectURL(source) : "";
      el<HTMLImageElement>("source-preview").src = sourceUrl;
    }
    el("source-name").textContent = s.source?.label ?? "";
    if (result !== s.result?.blob) {
      if (resultUrl) URL.revokeObjectURL(resultUrl);
      result = s.result?.blob;
      resultUrl = result ? URL.createObjectURL(result) : "";
      if (resultUrl) el<HTMLVideoElement>("video").src = resultUrl;
      else el<HTMLVideoElement>("video").removeAttribute("src");
    }
  };

  panel.subscribe(render);
  render();
  void panel.init();

  key.oninput = () => {
    if (!connected && connectionError) {
      connectionError = false;
      connectionMessage = "Not connected. Enter your API key and connect to verify it.";
    }
    render();
  };

  connectButton.onclick = async () => {
    if (panel.state.busy || connecting) return;
    if (connected) {
      connected = false;
      connectionError = false;
      key.value = "";
      connectionMessage = "Disconnected. Enter your Magic Hour API key to reconnect.";
      render();
      return;
    }
    const trimmed = key.value.trim();
    if (!trimmed) return;
    connecting = true;
    connectionError = false;
    connectionMessage = "Checking Magic Hour API key…";
    connectionAbort = new AbortController();
    const timer = setTimeout(() => connectionAbort?.abort(), 15_000);
    render();
    try {
      const response = await fetch("https://api.magichour.ai/v1/account", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${trimmed}`,
          Accept: "application/json",
          "X-MagicHour-Source": "adobe-express",
        },
        redirect: "error",
        signal: connectionAbort.signal,
      });
      if (!response.ok) {
        connected = false;
        connectionError = true;
        connectionMessage = friendlyHttpError(response.status);
        return;
      }
      const data = (await response.json()) as AccountInfo;
      const creditsText =
        typeof data.credits === "number" ? `${data.credits.toLocaleString("en-US")} credits` : "balance available";
      connected = true;
      connectionError = false;
      connectionMessage = `Connected · ${formatPlanTier(data.tier)} plan · ${creditsText}`;
    } catch {
      connected = false;
      connectionError = true;
      connectionMessage = "Could not verify your Magic Hour API key. Check your network connection and try again.";
    } finally {
      clearTimeout(timer);
      connectionAbort = undefined;
      connecting = false;
      render();
    }
  };

  el("selection").onclick = () => void panel.capture();
  fileInput.onchange = (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) void panel.selectFile(file);
  };
  el("remove").onclick = () => {
    fileInput.value = "";
    panel.removeImage();
  };
  el("stop").onclick = () => panel.stop();
  el("reset").onclick = () => {
    fileInput.value = "";
    void panel.reset();
  };
  el("generate").onclick = () => {
    if (!connected) return;
    if (requireGenerationConsent && !el<HTMLInputElement>("consent").reportValidity()) return;
    void panel.generate(key.value, {
      prompt: prompt.value,
      duration: Number(el<HTMLSelectElement>("duration").value),
      resolution: el<HTMLSelectElement>("resolution").value as DesignVideo.VideoOptions["resolution"],
      aspectRatio: el<HTMLSelectElement>("ratio").value as DesignVideo.VideoOptions["aspectRatio"],
    });
  };
  el("resume").onclick = () => {
    if (!connected) return;
    void panel.resume(key.value, project.value.trim());
  };
  el("insert").onclick = () => void panel.insert(key.value);
  addEventListener(
    "pagehide",
    () => {
      connectionAbort?.abort();
      key.value = "";
      panel.dispose();
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    },
    { once: true }
  );
}
