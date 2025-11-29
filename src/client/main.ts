import type {
  Asset,
  ScheduledJob,
  MediaType,
  Platform,
  TikTokSettings,
  InstagramSettings,
  AppSettings,
  DefaultCaptions,
} from "../shared/types";

const assetList = document.getElementById("asset-list") as HTMLUListElement;
const mediaFilter = document.getElementById("media-filter") as HTMLSelectElement;
const preview = document.getElementById("preview") as HTMLDivElement;
const form = document.getElementById("schedule-form") as HTMLFormElement;
const formStatus = document.getElementById("form-status") as HTMLParagraphElement;
const selectionCount = document.getElementById("selection-count") as HTMLSpanElement | null;
const selectAllBtn = document.getElementById("select-all") as HTMLButtonElement | null;
const jobsTableBody = document.getElementById("jobs-table-body") as HTMLTableSectionElement;
const healthIndicator = document.getElementById("health-indicator") as HTMLSpanElement;
const healthLabel = document.getElementById("health-label") as HTMLSpanElement;
const refreshJobsBtn = document.getElementById("refresh-jobs") as HTMLButtonElement;
const runAllJobsBtn = document.getElementById("run-all-jobs") as HTMLButtonElement | null;
const clearJobsBtn = document.getElementById("clear-jobs") as HTMLButtonElement | null;
const scheduledInput = form.elements.namedItem("scheduledFor") as HTMLInputElement;
const scheduleWindow = document.getElementById("schedule-window") as HTMLDivElement;
const scheduleRangeStart = form.elements.namedItem("scheduledRangeStart") as HTMLInputElement;
const scheduleRangeEnd = form.elements.namedItem("scheduledRangeEnd") as HTMLInputElement;
const captionInput = form.elements.namedItem("caption") as HTMLTextAreaElement;
const cycleCaptionsToggle = form.elements.namedItem("cycleDefaultCaptions") as
  | HTMLInputElement
  | null;
const saveDefaultsBtn = document.getElementById("save-default-settings") as
  | HTMLButtonElement
  | null;
const menuToggle = document.getElementById("menu-toggle") as HTMLButtonElement;
const menu = document.getElementById("menu") as HTMLDivElement;
const platformButtons = Array.from(
  document.querySelectorAll<HTMLButtonElement>("[data-platform-option]"),
);
const audioSelect = document.getElementById("audio-track") as HTMLSelectElement | null;
const audioRandomCheckbox = document.getElementById("audio-random") as HTMLInputElement | null;

let currentAssets: Asset[] = [];
const selectedAssets = new Map<string, Asset>();
let selectionAnchor: number | null = null;
let defaultCaptions: DefaultCaptions = ["", "", ""];
let defaultTikTokSettings: TikTokSettings | undefined;
let defaultInstagramSettings: InstagramSettings | undefined;
let platformDefaultsApplied = false;
type PlatformChoice = Platform | "both";
let platformChoice: PlatformChoice = "tiktok";
let audioTracks: { id: string; name: string; publicUrl: string }[] = [];

function getSingleSelectedAsset(): Asset | null {
  if (selectedAssets.size !== 1) return null;
  const iterator = selectedAssets.values().next();
  return iterator.value ?? null;
}

function updateSelection(asset: Asset, multiRange = false, toggleOnly = false): void {
  const index = currentAssets.findIndex((entry) => entry.id === asset.id);
  if (index === -1) return;

  if (toggleOnly) {
    if (selectedAssets.has(asset.id)) {
      selectedAssets.delete(asset.id);
    } else {
      selectedAssets.set(asset.id, asset);
      selectionAnchor = index;
    }
  } else if (multiRange && selectionAnchor !== null) {
    selectedAssets.clear();
    const start = Math.min(selectionAnchor, index);
    const end = Math.max(selectionAnchor, index);
    for (let i = start; i <= end; i++) {
      const current = currentAssets[i];
      selectedAssets.set(current.id, current);
    }
  } else {
    selectedAssets.clear();
    selectedAssets.set(asset.id, asset);
    selectionAnchor = index;
  }

  renderAssetList();
  renderPreview();
  updateCaptionToggleState();
  updateScheduleWindowState();
  updateAudioAvailability();
  updateSelectionCount();
}

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  if (!response.ok) {
    throw new Error(await response.text());
  }
  return (await response.json()) as T;
}

function renderAssetList(): void {
  assetList.innerHTML = "";
  currentAssets.forEach((asset) => {
    const item = document.createElement("li");
    item.classList.add("asset-card");
    if (selectedAssets.has(asset.id)) {
      item.classList.add("active");
    }
    item.innerHTML = `
      <div class="asset-card__checkbox">
        <input type="checkbox" ${selectedAssets.has(asset.id) ? "checked" : ""} aria-label="Select ${asset.name}" />
      </div>
      <div class="asset-card__details">
        <strong>${asset.name}</strong>
        <div>${(asset.size / 1_000_000).toFixed(2)} MB &middot; ${new Date(asset.updatedAt).toLocaleDateString()}</div>
      </div>
    `;
    const checkbox = item.querySelector("input[type='checkbox']") as HTMLInputElement;
    checkbox.addEventListener("click", (event) => {
      event.stopPropagation();
      const mouseEvent = event as MouseEvent;
      const isShift = mouseEvent.shiftKey;
      const isCtrl = mouseEvent.ctrlKey || mouseEvent.metaKey;
      updateSelection(asset, isShift, isCtrl);
    });
    item.addEventListener("click", (event) => {
      const mouseEvent = event instanceof MouseEvent ? event : undefined;
      const isShift = mouseEvent?.shiftKey ?? false;
      const isCtrl = mouseEvent ? mouseEvent.ctrlKey || mouseEvent.metaKey : false;
      updateSelection(asset, isShift, isCtrl);
    });
    assetList.appendChild(item);
  });
}

function renderPreview(): void {
  const single = getSingleSelectedAsset();
  if (!single) {
    preview.classList.add("placeholder");
    preview.innerHTML =
      selectedAssets.size > 1
        ? "More than one item selected."
        : "Select an asset to see the preview.";
    return;
  }

  preview.classList.remove("placeholder");
  preview.innerHTML = "";

  if (single.mediaType === "photo") {
    if (isHeic(single)) {
      const img = document.createElement("img");
      img.src = `/api/preview?assetId=${encodeURIComponent(single.id)}`;
      img.alt = `${single.name} preview`;
      img.onerror = () => {
        preview.innerHTML = `
          <div class="preview-message">
            <p>Unable to render HEIC file.</p>
            <a href="${single.publicUrl}" target="_blank" rel="noopener noreferrer">Download instead</a>
          </div>
        `;
      };
      preview.appendChild(img);
    } else {
      const img = document.createElement("img");
      img.src = single.publicUrl;
      img.alt = single.name;
      preview.appendChild(img);
    }
  } else {
    const video = document.createElement("video");
    video.controls = true;
    video.src = `/api/preview?assetId=${encodeURIComponent(single.id)}`;
    preview.appendChild(video);
  }
}

function getAvailableDefaultCaptions(): string[] {
  return defaultCaptions.filter((caption) => caption.trim().length > 0);
}

function hasAvailableDefaultCaptions(): boolean {
  return getAvailableDefaultCaptions().length > 0;
}

function getRandomDefaultCaption(): string | undefined {
  const available = getAvailableDefaultCaptions();
  if (available.length === 0) return undefined;
  const caption = available[Math.floor(Math.random() * available.length)];
  return caption.trim();
}

function updateSelectionCount(): void {
  if (!selectionCount) return;
  const count = selectedAssets.size;
  selectionCount.textContent = count === 1 ? "1 selected" : `${count} selected`;
}

function selectAllAssets(): void {
  const allSelected = currentAssets.length > 0 && selectedAssets.size === currentAssets.length;
  selectedAssets.clear();
  if (!allSelected) {
    currentAssets.forEach((asset, idx) => {
      selectedAssets.set(asset.id, asset);
      if (idx === 0) selectionAnchor = 0;
    });
  } else {
    selectionAnchor = null;
  }

  renderAssetList();
  renderPreview();
  updateCaptionToggleState();
  updateScheduleWindowState();
  updateAudioAvailability();
  updateSelectionCount();
}

function updateCaptionToggleState(): void {
  if (!cycleCaptionsToggle) return;
  const hasDefaults = hasAvailableDefaultCaptions();
  const hasSelection = selectedAssets.size > 0;
  cycleCaptionsToggle.disabled = !hasDefaults;
  if (!hasDefaults) {
    cycleCaptionsToggle.checked = false;
    cycleCaptionsToggle.title = "Add default captions in Settings to enable this";
  } else if (!hasSelection) {
    cycleCaptionsToggle.title =
      "Random captions will be applied when you queue selected assets";
  } else {
    cycleCaptionsToggle.title = "Assign a random saved caption per asset";
  }
  updateCaptionRequirement();
}

async function loadAppSettings(): Promise<void> {
  try {
    const data = await fetchJson<{ settings: AppSettings }>("/api/settings");
    defaultCaptions = data.settings.defaultCaptions ?? ["", "", ""];
    defaultTikTokSettings = data.settings.defaultTikTokSettings;
    defaultInstagramSettings = data.settings.defaultInstagramSettings;
    applyStoredPlatformDefaults();
  } catch (error) {
    console.error("Unable to fetch settings", error);
    defaultCaptions = ["", "", ""];
  } finally {
    updateCaptionToggleState();
  }
}

function initPlatformToggle(): void {
  if (platformButtons.length === 0) return;
  platformButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const option = button.dataset.platformOption as PlatformChoice | undefined;
      if (!option) return;
      selectPlatform(option);
    });
  });
  selectPlatform(platformChoice);
}

function selectPlatform(choice: PlatformChoice): void {
  platformChoice = choice;
  platformButtons.forEach((button) => {
    const isActive = button.dataset.platformOption === choice;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-pressed", isActive ? "true" : "false");
  });
}

function resetPlatformSelection(): void {
  selectPlatform("tiktok");
}

function getSelectedPlatforms(): Platform[] {
  return platformChoice === "both" ? ["tiktok", "instagram"] : [platformChoice];
}

function applyStoredPlatformDefaults(force = false): void {
  if (!platformDefaultsApplied || force) {
    applyTikTokDefaults(defaultTikTokSettings);
    applyInstagramDefaults(defaultInstagramSettings);
    platformDefaultsApplied = true;
  }
}

function applyTikTokDefaults(settings?: TikTokSettings): void {
  (form.elements.namedItem("allowDuet") as HTMLInputElement).checked = Boolean(
    settings?.allowDuet,
  );
  (form.elements.namedItem("allowStitch") as HTMLInputElement).checked = Boolean(
    settings?.allowStitch,
  );
  (form.elements.namedItem("commentDisabled") as HTMLInputElement).checked = Boolean(
    settings?.commentDisabled,
  );
  const visibility = form.elements.namedItem("visibility") as HTMLSelectElement;
  if (settings?.visibility) {
    visibility.value = settings.visibility;
  } else if (!visibility.value) {
    visibility.value = "public";
  }
}

function applyInstagramDefaults(settings?: InstagramSettings): void {
  (form.elements.namedItem("shareToFeed") as HTMLInputElement).checked = Boolean(
    settings?.shareToFeed,
  );
  (form.elements.namedItem("shareToStory") as HTMLInputElement).checked = Boolean(
    settings?.shareToStory,
  );
  (form.elements.namedItem("allowComments") as HTMLInputElement).checked = Boolean(
    settings?.allowComments,
  );
  (form.elements.namedItem("brandedContent") as HTMLInputElement).checked = Boolean(
    settings?.brandedContent,
  );
}

function updateScheduleWindowState(): void {
  if (!scheduleWindow) return;
  const hasMultiple = selectedAssets.size > 1;
  scheduleWindow.classList.toggle("multiple", hasMultiple);
}

function resolveScheduleTimes(count: number): string[] | null {
  if (count <= 1) return [];
  const startValue = scheduleRangeStart.value;
  const endValue = scheduleRangeEnd.value;
  if (!startValue || !endValue) {
    setFormStatus("Enter both start and end times for the schedule window.", true);
    return null;
  }
  const startDate = new Date(startValue);
  const endDate = new Date(endValue);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    setFormStatus("Provide valid dates for the schedule window.", true);
    return null;
  }
  if (endDate.getTime() < startDate.getTime()) {
    setFormStatus("Window end must be after the start time.", true);
    return null;
  }
  const times: string[] = [];
  const startMs = startDate.getTime();
  const endMs = endDate.getTime();
  const divisor = Math.max(count - 1, 1);
  const step = divisor === 0 ? 0 : (endMs - startMs) / divisor;
  for (let i = 0; i < count; i++) {
    const timestamp = startMs + step * i;
    times.push(new Date(timestamp).toISOString());
  }
  return times;
}

async function loadAssets(mediaType: MediaType): Promise<void> {
  try {
    const data = await fetchJson<{ assets: Asset[] }>(`/api/assets?mediaType=${mediaType}`);
    currentAssets = data.assets;
  } catch (error) {
    console.error("Failed to load assets", error);
    currentAssets = [];
    setFormStatus("Unable to load assets. Please try again.", true);
  } finally {
    selectedAssets.clear();
    selectionAnchor = null;
    renderAssetList();
    renderPreview();
    updateCaptionToggleState();
    updateScheduleWindowState();
    updateAudioAvailability(mediaType);
    updateSelectionCount();
  }
}

function collectSettings(platform: Platform): TikTokSettings | InstagramSettings | undefined {
  if (platform === "tiktok") {
    return {
      allowDuet: (form.elements.namedItem("allowDuet") as HTMLInputElement).checked,
      allowStitch: (form.elements.namedItem("allowStitch") as HTMLInputElement).checked,
      commentDisabled: (form.elements.namedItem("commentDisabled") as HTMLInputElement).checked,
      visibility: (form.elements.namedItem("visibility") as HTMLSelectElement).value as
        | "public"
        | "friends"
        | "private",
    };
  }

  return {
    shareToFeed: (form.elements.namedItem("shareToFeed") as HTMLInputElement).checked,
    shareToStory: (form.elements.namedItem("shareToStory") as HTMLInputElement).checked,
    allowComments: (form.elements.namedItem("allowComments") as HTMLInputElement).checked,
    brandedContent: (form.elements.namedItem("brandedContent") as HTMLInputElement).checked,
  };
}

function getAudioSelection(): { audioTrackId?: string; audioRandom?: boolean } {
  const random = Boolean(audioRandomCheckbox?.checked);
  const selectedId = audioSelect?.value?.trim();
  const audioTrackId =
    !random && selectedId && selectedId.length > 0 ? selectedId : undefined;
  return {
    audioTrackId,
    audioRandom: random || undefined,
  };
}

function setFormStatus(message: string, isError = false): void {
  formStatus.textContent = message;
  formStatus.style.color = isError ? "#b91c1c" : "#166534";
}

async function submitForm(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const assets = Array.from(selectedAssets.values());
  if (assets.length === 0) {
    setFormStatus("Select at least one asset.", true);
    return;
  }

  try {
    const platforms = getSelectedPlatforms();
    const useRandomCaptions =
      Boolean(cycleCaptionsToggle?.checked) && hasAvailableDefaultCaptions();
    let scheduleOverrides: string[] = [];
    const captionOverrides = useRandomCaptions ? assets.map(() => getRandomDefaultCaption()) : [];
    if (assets.length > 1) {
      const resolved = resolveScheduleTimes(assets.length);
      if (!resolved) {
        return;
      }
      scheduleOverrides = resolved;
    }
    const payloads = assets.flatMap((asset, index) => {
      const captionOverride = useRandomCaptions ? captionOverrides[index] : undefined;
      const scheduledForOverride = scheduleOverrides[index];
      return platforms.map((platform) =>
        buildPayload(asset, platform, captionOverride, scheduledForOverride),
      );
    });
    await Promise.all(
      payloads.map((payload) =>
        fetchJson<{ job: ScheduledJob }>("/api/schedule", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }),
      ),
    );
    setFormStatus(
      assets.length === 1
        ? "Added to queue."
        : `Added ${assets.length} items to queue.`,
    );
    form.reset();
    setDefaultScheduleTimes();
    applyStoredPlatformDefaults(true);
    resetPlatformSelection();
    selectedAssets.clear();
    selectionAnchor = null;
    renderAssetList();
    renderPreview();
    updateCaptionToggleState();
    updateScheduleWindowState();
    await refreshJobs();
  } catch (error) {
    setFormStatus(error instanceof Error ? error.message : "Unable to schedule", true);
  }
}

async function savePlatformDefaults(): Promise<void> {
  if (!saveDefaultsBtn) return;
  saveDefaultsBtn.disabled = true;
  setFormStatus("Saving defaults...");
  try {
    const payload = {
      defaultTikTokSettings: collectSettings("tiktok") as TikTokSettings,
      defaultInstagramSettings: collectSettings("instagram") as InstagramSettings,
    };
    await fetchJson<{ settings: AppSettings }>("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    defaultTikTokSettings = payload.defaultTikTokSettings;
    defaultInstagramSettings = payload.defaultInstagramSettings;
    applyStoredPlatformDefaults(true);
    setFormStatus("Defaults saved");
  } catch (error) {
    console.error(error);
    setFormStatus("Unable to save defaults", true);
  } finally {
    saveDefaultsBtn.disabled = false;
  }
}

function buildPayload(
  asset: Asset,
  platform: Platform,
  captionOverride?: string,
  scheduledForOverride?: string,
) {
  const chosenCaption = captionOverride ?? captionInput.value;
  const fallbackCaption = getRandomDefaultCaption();
  const caption = applyCaptionTemplate(
    chosenCaption && chosenCaption.trim().length > 0 ? chosenCaption : fallbackCaption ?? "",
    asset,
  );
  const audioSettings = getAudioSelection();
  const mergedSettings = {
    ...(collectSettings(platform) ?? {}),
    ...audioSettings,
  };

  return {
    assetId: asset.id,
    platform,
    caption,
    mediaType: asset.mediaType,
    scheduledFor: scheduledForOverride ?? new Date(scheduledInput.value).toISOString(),
    settings: mergedSettings,
  };
}

function applyCaptionTemplate(template: string, asset: Asset | null): string {
  const placeholder = "{ShoeName}";
  const value = asset?.name ? stripExtension(asset.name) : placeholder;
  const replaced = template.split(placeholder).join(value);
  return replaced.trim();
}

function stripExtension(name: string): string {
  const lastDot = name.lastIndexOf(".");
  if (lastDot <= 0) return name;
  return name.slice(0, lastDot);
}

function renderJobsTable(jobs: ScheduledJob[]): void {
  jobsTableBody.innerHTML = "";
  jobs.forEach((job) => {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td class="job-asset-cell">
        <button class="icon-button" title="Remove job">&times;</button>
        <span>${job.asset.name}</span>
      </td>
      <td>${job.platform}</td>
      <td>${new Date(job.scheduledFor).toLocaleString()}</td>
      <td><span class="badge ${job.state}">${job.state}</span></td>
      <td class="job-actions"></td>
    `;
    const assetDeleteBtn = row.querySelector(".job-asset-cell .icon-button") as HTMLButtonElement;
    assetDeleteBtn.addEventListener("click", () => deleteJob(job.id));

    const actionsCell = row.querySelector(".job-actions") as HTMLTableCellElement;

    if (job.state === "queued") {
      const runBtn = document.createElement("button");
      runBtn.textContent = "Run now";
      runBtn.addEventListener("click", () => runJob(job.id));
      actionsCell.appendChild(runBtn);
    } else if (job.error) {
      const errorSpan = document.createElement("span");
      errorSpan.textContent = job.error;
      actionsCell.appendChild(errorSpan);
    }
    jobsTableBody.appendChild(row);
  });
}

async function runJob(id: string): Promise<void> {
  try {
    await fetchJson(`/api/jobs/${id}/run`, { method: "POST" });
    await refreshJobs();
  } catch (error) {
    console.error(error);
  }
}

async function deleteJob(id: string): Promise<void> {
  try {
    const response = await fetch(`/api/jobs/${id}`, { method: "DELETE" });
    if (!response.ok) {
      throw new Error("Failed to delete job");
    }
    await refreshJobs();
  } catch (error) {
    console.error("Failed to delete job", error);
  }
}

async function refreshJobs(): Promise<void> {
  const data = await fetchJson<{ jobs: ScheduledJob[] }>("/api/jobs");
  renderJobsTable(data.jobs);
}

async function checkHealth(): Promise<void> {
  try {
    await fetchJson("/api/health");
    healthIndicator.classList.add("ok");
    healthIndicator.classList.remove("error");
    healthLabel.textContent = "API online";
  } catch {
    healthIndicator.classList.add("error");
    healthLabel.textContent = "API offline";
  }
}

async function loadAudioTracks(): Promise<void> {
  if (!audioSelect) return;
  audioSelect.innerHTML = `<option value="">No audio</option>`;
  try {
    const data = await fetchJson<{ tracks: { id: string; name: string; publicUrl: string }[] }>(
      "/api/audio-tracks",
    );
    audioTracks = data.tracks;
    data.tracks.forEach((track) => {
      const option = document.createElement("option");
      option.value = track.id;
      option.textContent = track.name;
      audioSelect.appendChild(option);
    });
  } catch (error) {
    console.warn("Unable to load audio tracks", error);
  }
}

function initAudioControls(): void {
  if (!audioSelect || !audioRandomCheckbox) return;
  audioRandomCheckbox.addEventListener("change", () => {
    audioSelect.disabled = audioRandomCheckbox.checked;
  });
}

function currentMediaType(): MediaType {
  const firstSelected = selectedAssets.values().next().value as Asset | undefined;
  if (firstSelected?.mediaType === "reel" || firstSelected?.mediaType === "photo") {
    return firstSelected.mediaType;
  }
  return mediaFilter.value as MediaType;
}

function updateAudioAvailability(mediaType?: MediaType): void {
  if (!audioSelect || !audioRandomCheckbox) return;
  const type = mediaType ?? currentMediaType();
  const allowAudio = type === "reel";
  audioSelect.disabled = !allowAudio || Boolean(audioRandomCheckbox.checked);
  audioRandomCheckbox.disabled = !allowAudio;
  if (!allowAudio) {
    audioSelect.value = "";
    audioRandomCheckbox.checked = false;
  }
}

function init(): void {
  setDefaultScheduleTimes();
  mediaFilter.addEventListener("change", () => {
    const mediaType = mediaFilter.value as MediaType;
    updateAudioAvailability(mediaType);
    void loadAssets(mediaType);
  });
  form.addEventListener("submit", (event) => {
    void submitForm(event as SubmitEvent);
  });
  refreshJobsBtn.addEventListener("click", () => {
    void refreshJobs();
  });
  runAllJobsBtn?.addEventListener("click", () => {
    void runAllQueuedJobs();
  });
  clearJobsBtn?.addEventListener("click", () => {
    void clearJobs();
  });
  saveDefaultsBtn?.addEventListener("click", () => {
    void savePlatformDefaults();
  });
  selectAllBtn?.addEventListener("click", () => {
    selectAllAssets();
  });
  cycleCaptionsToggle?.addEventListener("change", () => {
    updateCaptionRequirement();
    if (cycleCaptionsToggle?.checked && hasAvailableDefaultCaptions()) {
      const template = getRandomDefaultCaption();
      if (template) {
        const previewAsset = getSingleSelectedAsset();
        captionInput.value = applyCaptionTemplate(template, previewAsset ?? null);
      }
    }
  });
  initMenu();
  initPlatformToggle();
  initAudioControls();
  updateCaptionToggleState();
  updateScheduleWindowState();
  void loadAppSettings();
  void checkHealth();
  void loadAssets(mediaFilter.value as MediaType);
  void loadAudioTracks();
  void refreshJobs();
  setInterval(() => {
    void refreshJobs();
    void checkHealth();
  }, 15000);
}

function updateCaptionRequirement(): void {
  captionInput.required = false;
  captionInput.setCustomValidity("");
}

function initMenu(): void {
  if (!menuToggle || !menu) return;
  menuToggle.addEventListener("click", (event) => {
    event.stopPropagation();
    menu.classList.toggle("open");
  });
  document.addEventListener("click", (event) => {
    if (!menu.classList.contains("open")) return;
    if (event.target instanceof Node && menu.contains(event.target)) return;
    if (event.target === menuToggle) return;
    menu.classList.remove("open");
  });
}

function toLocalInputValue(date: Date): string {
  const pad = (value: number) => value.toString().padStart(2, "0");
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function setDefaultScheduleTimes(): void {
  const now = Date.now();
  const start = new Date(now + 60 * 60 * 1000);
  const end = new Date(now + 2 * 60 * 60 * 1000);
  scheduledInput.value = toLocalInputValue(start);
  scheduleRangeStart.value = toLocalInputValue(start);
  scheduleRangeEnd.value = toLocalInputValue(end);
}

function isHeic(asset: Asset): boolean {
  const name = asset.name.toLowerCase();
  const url = asset.publicUrl.toLowerCase();
  const type = asset.contentType?.toLowerCase() ?? "";
  return (
    name.endsWith(".heic") ||
    name.endsWith(".heif") ||
    url.endsWith(".heic") ||
    url.endsWith(".heif") ||
    type.includes("heic") ||
    type.includes("heif")
  );
}

async function runAllQueuedJobs(): Promise<void> {
  if (!runAllJobsBtn) return;
  runAllJobsBtn.disabled = true;
  runAllJobsBtn.textContent = "Scheduling...";
  try {
    await fetchJson("/api/jobs/run-all", { method: "POST" });
    await refreshJobs();
  } catch (error) {
    console.error("Failed to run queue", error);
  } finally {
    runAllJobsBtn.disabled = false;
    runAllJobsBtn.textContent = "Schedule now";
  }
}

async function clearJobs(): Promise<void> {
  if (!clearJobsBtn) return;
  clearJobsBtn.disabled = true;
  clearJobsBtn.textContent = "Clearing...";
  try {
    await fetchJson("/api/jobs/clear", { method: "POST" });
    await refreshJobs();
  } catch (error) {
    console.error("Failed to clear queue", error);
  } finally {
    clearJobsBtn.disabled = false;
    clearJobsBtn.textContent = "Clear queue";
  }
}

init();
