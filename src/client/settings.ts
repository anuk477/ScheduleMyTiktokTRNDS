import type { AppSettings, DefaultCaptions } from "../shared/types";

const settingsForm = document.getElementById("settings-form") as HTMLFormElement;
const settingsStatus = document.getElementById("settings-status") as HTMLSpanElement;
const menuToggle = document.getElementById("menu-toggle") as HTMLButtonElement;
const menu = document.getElementById("menu") as HTMLDivElement;
const captionFieldNames = ["defaultCaption1", "defaultCaption2", "defaultCaption3"] as const;

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  if (!response.ok) {
    throw new Error(await response.text());
  }
  return (await response.json()) as T;
}

function setSettingsStatus(message: string, isError = false): void {
  settingsStatus.textContent = message;
  settingsStatus.style.color = isError ? "#b91c1c" : "#166534";
}

async function loadSettings(): Promise<void> {
  try {
    const data = await fetchJson<{ settings: AppSettings }>("/api/settings");
    populateSettingsForm(data.settings);
    setSettingsStatus("Settings loaded");
  } catch (error) {
    console.error(error);
    setSettingsStatus("Unable to load settings", true);
  }
}

function populateSettingsForm(settings: AppSettings): void {
  setInputValue("port", settings.port?.toString() ?? "");
  setInputValue("jobPollIntervalMs", settings.jobPollIntervalMs?.toString() ?? "");
  setInputValue("googleCredentialsPath", settings.googleCredentialsPath ?? "");
  setInputValue("gcpProjectId", settings.gcpProjectId ?? "");
  setInputValue("gcsBucket", settings.gcsBucket ?? "");
  setInputValue("tiktokClientKey", settings.tiktokClientKey ?? "");
  setInputValue("tiktokClientSecret", settings.tiktokClientSecret ?? "");
  setInputValue("tiktokRedirectUri", settings.tiktokRedirectUri ?? "");
  setInputValue("tiktokAccessToken", settings.tiktokAccessToken ?? "");
  setInputValue("tiktokOpenId", settings.tiktokOpenId ?? "");
  setInputValue("igRedirectUri", settings.igRedirectUri ?? "");
  setInputValue("igBusinessAccountId", settings.igBusinessAccountId ?? "");
  setInputValue("igAppId", settings.igAppId ?? "");
  setInputValue("igAppSecret", settings.igAppSecret ?? "");
  setInputValue("igAccessToken", settings.igAccessToken ?? "");
  setInputValue("slackBotToken", settings.slackBotToken ?? "");
  setInputValue("slackChannel", settings.slackChannel ?? "");
  setInputValue("slackUserId", settings.slackUserId ?? "");
  setCheckboxValue("enableSlackNotifications", settings.enableSlackNotifications);
  setCaptionValues(settings.defaultCaptions);
}

function setInputValue(name: string, value: string): void {
  const input = settingsForm.elements.namedItem(name) as
    | HTMLInputElement
    | HTMLTextAreaElement
    | null;
  if (input) {
    input.value = value;
  }
}

function setCheckboxValue(name: string, checked: boolean | undefined): void {
  const input = settingsForm.elements.namedItem(name) as HTMLInputElement;
  if (input) {
    input.checked = Boolean(checked);
  }
}

function textInputValue(name: string): string | undefined {
  const input = settingsForm.elements.namedItem(name) as HTMLInputElement;
  const value = input?.value.trim() ?? "";
  return value.length > 0 ? value : undefined;
}

function parseNumberInput(name: string): number | undefined {
  const input = settingsForm.elements.namedItem(name) as HTMLInputElement;
  if (!input) return undefined;
  const value = input.value.trim();
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function buildSettingsPayload(): Partial<AppSettings> {
  return {
    port: parseNumberInput("port"),
    jobPollIntervalMs: parseNumberInput("jobPollIntervalMs"),
    googleCredentialsPath: textInputValue("googleCredentialsPath"),
    gcpProjectId: textInputValue("gcpProjectId"),
    gcsBucket: textInputValue("gcsBucket"),
    tiktokClientKey: textInputValue("tiktokClientKey"),
    tiktokClientSecret: textInputValue("tiktokClientSecret"),
    tiktokRedirectUri: textInputValue("tiktokRedirectUri"),
    tiktokAccessToken: textInputValue("tiktokAccessToken"),
    tiktokOpenId: textInputValue("tiktokOpenId"),
    igRedirectUri: textInputValue("igRedirectUri"),
    igBusinessAccountId: textInputValue("igBusinessAccountId"),
    igAppId: textInputValue("igAppId"),
    igAppSecret: textInputValue("igAppSecret"),
    igAccessToken: textInputValue("igAccessToken"),
    slackBotToken: textInputValue("slackBotToken"),
    slackChannel: textInputValue("slackChannel"),
    slackUserId: textInputValue("slackUserId"),
    enableSlackNotifications: (
      settingsForm.elements.namedItem("enableSlackNotifications") as HTMLInputElement
    ).checked,
    defaultCaptions: getCaptionValues(),
  };
}

async function submitSettingsForm(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  try {
    const payload = buildSettingsPayload();
    await fetchJson<{ settings: AppSettings }>("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    setSettingsStatus("Settings saved");
    await loadSettings();
  } catch (error) {
    console.error(error);
    setSettingsStatus("Failed to save settings", true);
  }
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

function init(): void {
  settingsForm.addEventListener("submit", (event) => {
    void submitSettingsForm(event as SubmitEvent);
  });
  initMenu();
  void loadSettings();
}

init();

function setCaptionValues(values: DefaultCaptions): void {
  captionFieldNames.forEach((name, index) => {
    setInputValue(name, values[index] ?? "");
  });
}

function getCaptionValues(): DefaultCaptions {
  return captionFieldNames.map((name) => {
    const element = settingsForm.elements.namedItem(name) as
      | HTMLInputElement
      | HTMLTextAreaElement
      | null;
    return element?.value.trim() ?? "";
  }) as DefaultCaptions;
}
