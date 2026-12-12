import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { useState } from "preact/hooks";
import { callBackend, toNumericId, getIdToken } from "../../shared/api.js";

export default async () => {
  render(<AiRecognitionBlock />, document.body);
};

function AiRecognitionBlock() {
  const productId = toNumericId(
    shopify.data.selected && shopify.data.selected[0]
      ? shopify.data.selected[0].id
      : ""
  );
  const [state, setState] = useState({ busy: false, message: "", tone: "" });

  async function runAiAutoFill() {
    if (state.busy) return;
    setState({ busy: true, message: "", tone: "" });
    try {
      const token = await getIdToken();
      if (!token) {
        setState({ busy: false, message: "Kon geen Shopify-sessietoken ophalen.", tone: "critical" });
        return;
      }
      const res = await callBackend("/api/shopify/ai-auto-fill-now", {
        token,
        body: { productId },
      });
      if (!res.ok) {
        setState({ busy: false, message: res.error || "Ophalen mislukt.", tone: "critical" });
        return;
      }
      const filled = res.data.filled || [];
      if (filled.length > 0) {
        setState({
          busy: false,
          message: `Aangevuld vanaf foto's: ${filled.map((f) => f.key).join(", ")}.`,
          tone: "success",
        });
      } else {
        setState({ busy: false, message: res.data.reason || "Niets gevonden om aan te vullen.", tone: "subdued" });
      }
    } catch {
      setState({ busy: false, message: "Ophalen mislukt. Probeer het opnieuw.", tone: "critical" });
    }
  }

  return (
    <s-admin-block
      heading="AI-herkenning"
      collapsedSummary="Lege velden aanvullen vanaf de productfoto's"
    >
      <s-stack direction="block" gap="base">
        <s-text>
          Haalt lege velden op uit de huidige productfoto's (bijv. batterijconditie, opslag, kleur). Al ingevulde
          velden blijven altijd staan — titel en handmatige invoer gaan altijd voor.
        </s-text>
        {state.message ? (
          <s-text tone={state.tone === "success" ? "success" : state.tone === "subdued" ? "subdued" : "critical"}>
            {state.message}
          </s-text>
        ) : null}
        <s-button loading={state.busy} disabled={state.busy} onClick={runAiAutoFill}>
          Info ophalen via AI
        </s-button>
      </s-stack>
    </s-admin-block>
  );
}
