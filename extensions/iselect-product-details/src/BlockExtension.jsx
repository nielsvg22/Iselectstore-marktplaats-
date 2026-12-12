import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { validateQuickProductData } from "../../../lib/templates/quickProduct";
import { applyModelAutofill } from "../../../lib/templates/modelSpecs";
import { ProductForm } from "../../shared/ProductForm.jsx";
import {
  callBackend,
  uploadImages,
  toNumericId,
  getIdToken,
} from "../../shared/api.js";

export default async () => {
  render(<ProductEditBlock />, document.body);
};

function issuesByKey(validation) {
  const map = {};
  for (const issue of validation.issues) {
    map[issue.key] = issue.message;
  }
  return map;
}

function issuesFromList(list) {
  const map = {};
  for (const issue of list || []) {
    map[issue.key] = issue.message;
  }
  return map;
}

function issueSummary(validation) {
  return validation.issues.map((issue) => issue.message).join(" ");
}

function ProductEditBlock() {
  const productId = toNumericId(
    shopify.data.selected && shopify.data.selected[0]
      ? shopify.data.selected[0].id
      : ""
  );
  const [loadState, setLoadState] = useState({ loading: true, error: "" });
  const [read, setRead] = useState(null);
  const [productType, setProductType] = useState("");
  const [values, setValues] = useState({});
  const [status, setStatus] = useState("");
  const [issues, setIssues] = useState({});
  const [formError, setFormError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [imageState, setImageState] = useState(null);
  const [aiState, setAiState] = useState(null);
  const savedModel = useRef("");

  async function load() {
    setLoadState({ loading: true, error: "" });
    try {
      const token = await getIdToken();
      if (!token) {
        setLoadState({
          loading: false,
          error:
            "Kon geen Shopify-sessietoken ophalen. Ververs de pagina en probeer opnieuw.",
        });
        return;
      }
      const res = await callBackend(
        `/api/shopify/quick-product?id=${encodeURIComponent(productId)}`,
        { method: "GET", token }
      );
      if (!res.ok) {
        setLoadState({ loading: false, error: res.error });
        return;
      }
      savedModel.current = res.data.values?.model || "";
      setRead(res.data);
      setProductType(res.data.productType || "");
      setValues(res.data.values || {});
      setStatus(res.data.status || "");
      setIssues({});
      setFormError("");
      setSavedMessage("");
      setLoadState({ loading: false, error: "" });
    } catch (err) {
      setLoadState({
        loading: false,
        error: "Het product kon niet worden geladen. Probeer het opnieuw.",
      });
    }
  }

  useEffect(() => {
    load();
  }, [productId]);

  useEffect(() => {
    if (!productId || !read || busy) return;
    let cancelled = false;
    let checking = false;

    async function refreshModel() {
      if (checking) return;
      checking = true;
      try {
        const token = await getIdToken();
        if (!token || cancelled) return;
        const res = await callBackend(
          `/api/shopify/quick-product?id=${encodeURIComponent(productId)}&field=model`,
          { method: "GET", token },
        );
        if (cancelled || !res.ok || typeof res.data?.model !== "string") return;
        const nextModel = res.data.model;
        const previousModel = savedModel.current;
        if (nextModel === previousModel) return;
        savedModel.current = nextModel;
        setValues((previous) => (previous.model || "") === previousModel
          ? { ...previous, model: nextModel }
          : previous);
      } catch {
        // Keep the current form if a background refresh fails.
      } finally {
        checking = false;
      }
    }

    const timer = setInterval(refreshModel, 12000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [productId, read, busy]);

  function handleProductTypeChange(next) {
    setProductType(next);
    setIssues({});
    setFormError("");
    setSavedMessage("");
  }

  function handleValueChange(key, value) {
    setValues((prev) => applyModelAutofill(productType, key, value, { ...prev, [key]: value }));
    setSavedMessage("");
    setIssues((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setFormError("");
    setSavedMessage("");
    try {
      const validation = validateQuickProductData(productType, values);
      setIssues(issuesByKey(validation));
      if (!validation.ok) {
        setFormError(
          `Vul de gemarkeerde velden correct in. ${issueSummary(validation)}`.trim()
        );
        return;
      }
      const token = await getIdToken();
      if (!token) {
        setFormError("Kon geen Shopify-sessietoken ophalen.");
        return;
      }
      const res = await callBackend("/api/shopify/quick-update", {
        token,
        body: {
          productId,
          productType,
          values: validation.values,
        },
      });
      if (!res.ok) {
        setFormError(res.error);
        if (res.issues && res.issues.length) {
          setIssues(issuesFromList(res.issues));
        }
        return;
      }
      if (res.data) {
        savedModel.current = validation.values.model || "";
        setStatus(res.data.status || status);
        setRead((prev) => (prev ? { ...prev, ...res.data } : prev));
      }
      setSavedMessage(
        "Opgeslagen — Shopify-titel en metafields zijn bijgewerkt."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleFiles(files) {
    if (!files || files.length === 0) return;
    if (imageState && imageState.busy) return;
    setImageState({ busy: true, message: "" });
    try {
      const token = await getIdToken();
      if (!token) {
        setImageState({
          busy: false,
          message: "Kon geen Shopify-sessietoken ophalen.",
        });
        return;
      }
      const uploaded = await uploadImages({ token, productId, files });
      let message = "";
      if (uploaded.added > 0) {
        message = `${uploaded.added} afbeelding${
          uploaded.added === 1 ? "" : "en"
        } toegevoegd.`;
      }
      if (uploaded.error) {
        message = message ? `${message} ${uploaded.error}` : uploaded.error;
      }
      setImageState({ busy: false, message });
    } finally {
      setImageState((prev) =>
        prev && prev.busy
          ? { busy: false, message: prev.message || "Upload afgebroken." }
          : prev
      );
    }
  }

  async function runAiAutoFill() {
    if (aiState && aiState.busy) return;
    setAiState({ busy: true, message: "" });
    try {
      const token = await getIdToken();
      if (!token) {
        setAiState({ busy: false, message: "Kon geen Shopify-sessietoken ophalen." });
        return;
      }
      const res = await callBackend("/api/shopify/ai-auto-fill-now", {
        token,
        body: { productId },
      });
      if (!res.ok) {
        setAiState({ busy: false, message: res.error || "Ophalen mislukt." });
        return;
      }
      const filled = res.data.filled || [];
      if (filled.length > 0) {
        setAiState({
          busy: false,
          message: `Aangevuld vanaf foto's: ${filled.map((f) => f.key).join(", ")}.`,
          tone: "success",
        });
        load();
      } else {
        setAiState({ busy: false, message: res.data.reason || "Niets gevonden om aan te vullen.", tone: "subdued" });
      }
    } catch {
      setAiState({ busy: false, message: "Ophalen mislukt. Probeer het opnieuw." });
    }
  }

  return (
    <s-admin-block
      heading="iSelect productgegevens"
      collapsedSummary="Template-velden, prijzen en titels bewerken"
    >
      <s-stack direction="block" gap="base">
        {loadState.loading ? (
          <s-spinner accessibilityLabel="Product laden…" />
        ) : null}

        {loadState.error ? (
          <s-stack direction="block" gap="base">
            <s-banner tone="critical" heading="Laden mislukt">
              {loadState.error}
            </s-banner>
            <s-button onClick={load}>Opnieuw proberen</s-button>
          </s-stack>
        ) : null}

        {!loadState.loading && !loadState.error && read ? (
          <s-stack direction="block" gap="base">
            {formError ? (
              <s-banner tone="critical" heading="Fout">
                {formError}
              </s-banner>
            ) : null}
            {savedMessage ? (
              <s-banner tone="success" heading="Opgeslagen">
                {savedMessage}
              </s-banner>
            ) : null}

            <ProductForm
              productType={productType}
              onProductTypeChange={handleProductTypeChange}
              status={status}
              values={values}
              issues={issues}
              onChange={handleValueChange}
            />

            <s-button loading={busy} disabled={busy} onClick={save}>
              Opslaan
            </s-button>

            <s-divider />
            <s-text type="strong">AI-herkenning</s-text>
            <s-text>Haalt lege velden op uit de huidige productfoto's (bijv. batterijconditie, opslag, kleur). Al ingevulde velden blijven altijd staan.</s-text>
            {aiState && aiState.message ? (
              <s-text tone={aiState.tone === "success" ? "success" : aiState.tone === "subdued" ? "subdued" : "critical"}>
                {aiState.message}
              </s-text>
            ) : null}
            <s-button loading={Boolean(aiState && aiState.busy)} disabled={Boolean(aiState && aiState.busy)} onClick={runAiAutoFill}>
              Info ophalen via AI
            </s-button>

            <s-divider />
            <s-text type="strong">Afbeeldingen</s-text>
            {imageState && imageState.message ? (
              <s-text>{imageState.message}</s-text>
            ) : null}
            <s-drop-zone
              accept=".jpg,.jpeg,.png,.webp,.gif,image/jpeg,image/png,image/webp,image/gif"
              multiple
              disabled={Boolean(imageState && imageState.busy)}
              label="Sleep afbeeldingen hierheen of klik om te selecteren (max. 3 MB per bestand)"
              onChange={(event) => handleFiles(event.currentTarget.files)}
            />
          </s-stack>
        ) : null}
      </s-stack>
    </s-admin-block>
  );
}
