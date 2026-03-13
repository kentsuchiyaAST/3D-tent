const frame = document.getElementById("designer-frame");
const designerStatus = document.getElementById("designer-status");
const designerAddress = document.getElementById("designer-address");
const stateRotation = document.getElementById("state-rotation");
const stateOx = document.getElementById("state-ox");
const stateOy = document.getElementById("state-oy");
const stateAlt = document.getElementById("state-alt");
const saveFeedback = document.getElementById("save-feedback");
const designNameInput = document.getElementById("design-name");
const savedDesigns = document.getElementById("saved-designs");

let currentState = null;

function formatMeters(value) {
  return `${Number(value || 0)}m`;
}

function renderState(state) {
  currentState = state;
  designerStatus.textContent = state.ready ? "Designer is ready." : "Designer active.";
  designerAddress.textContent = state.address || "No location selected yet.";
  stateRotation.textContent = `${state.rotation || 0}\u00b0`;
  stateOx.textContent = formatMeters(state.offsetX);
  stateOy.textContent = formatMeters(state.offsetY);
  stateAlt.textContent = formatMeters(state.altitude);
}

function renderSavedDesigns(items) {
  if (!items.length) {
    savedDesigns.innerHTML = '<p class="muted">No saved designs yet.</p>';
    return;
  }

  savedDesigns.innerHTML = items
    .map(
      (item) => `
        <article class="saved-item">
          <strong>${item.name}</strong>
          <span>${item.address || "No address"}</span>
          <span>Updated ${new Date(item.updatedAt).toLocaleString()}</span>
        </article>
      `
    )
    .join("");
}

async function refreshSavedDesigns() {
  const response = await fetch("/api/tent-designs");
  const payload = await response.json();
  renderSavedDesigns(payload.items || []);
}

async function saveCurrentDesign() {
  if (!currentState) {
    saveFeedback.textContent = "Open the designer and place the tent before saving.";
    return;
  }

  const name = designNameInput.value.trim() || "Untitled design";
  saveFeedback.textContent = "Saving...";

  const response = await fetch("/api/tent-designs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, state: currentState }),
  });
  const payload = await response.json();

  if (!response.ok) {
    saveFeedback.textContent = payload.error || "Save failed.";
    return;
  }

  saveFeedback.textContent = `Saved "${payload.name}".`;
  await refreshSavedDesigns();
}

window.addEventListener("message", (event) => {
  if (event.origin !== window.location.origin) {
    return;
  }

  const message = event.data || {};

  if (message.type === "ready") {
    designerStatus.textContent = "Designer loaded. Enter an address to begin.";
    return;
  }

  if (message.type === "stateChange") {
    renderState(message.payload || {});
    return;
  }

  if (message.type === "error") {
    designerStatus.textContent = message.payload?.message || "Designer error.";
  }
});

document.getElementById("reload-designer").addEventListener("click", () => {
  frame.src = frame.src;
});

document.getElementById("save-design").addEventListener("click", saveCurrentDesign);
document.getElementById("refresh-designs").addEventListener("click", refreshSavedDesigns);

refreshSavedDesigns().catch((error) => {
  saveFeedback.textContent = error.message;
});
