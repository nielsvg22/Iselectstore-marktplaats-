const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");
const backendUrlEl = document.getElementById("backendUrl");
const jobList = document.getElementById("jobList");
const autoStartToggle = document.getElementById("autoStartToggle");

const DOT_CLASS = {
  connecting: "dot-connecting",
  connected: "dot-connected",
  processing: "dot-processing",
  disconnected: "dot-disconnected",
  error: "dot-error",
};

const TEXT = {
  connecting: "Verbinden...",
  connected: "Verbonden — wachten op bestellingen",
  processing: "Bestelling wordt verwerkt...",
  disconnected: "Geen verbinding met de backend",
  error: "Fout",
};

window.api.onConfigInfo(({ backendUrl, autoStart }) => {
  backendUrlEl.textContent = backendUrl;
  autoStartToggle.checked = Boolean(autoStart);
});

window.api.onStatusUpdate(({ state, message, jobs }) => {
  statusDot.className = `dot ${DOT_CLASS[state] || "dot-connecting"}`;
  statusText.textContent = message || TEXT[state] || "";

  if (!jobs || jobs.length === 0) {
    jobList.innerHTML = '<li class="jobEmpty">Nog geen bestellingen binnengekomen.</li>';
    return;
  }

  jobList.innerHTML = jobs
    .map((job) => {
      const isError = job.status.startsWith("Fout");
      return `<li>
        <span>${job.orderNumber}</span>
        <span class="${isError ? "jobErr" : "jobOk"}">${job.status}</span>
        <span class="jobTime">${job.time}</span>
      </li>`;
    })
    .join("");
});

autoStartToggle.addEventListener("change", () => {
  window.api.setAutoStart(autoStartToggle.checked);
});
