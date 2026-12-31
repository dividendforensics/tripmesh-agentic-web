// Mounts the official browser runtime (runtime/, with the small patches UPSTREAM-NOTICE.md
// lists) for one published network.
// It adds one thing the runtime leaves out: a consent card for partners that this same
// origin publishes, so every partner network asks the visitor before it is loaded.
export function needsKey(engine) {
  return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
}

export function askBeforeSameOriginPartners(engine) {
  const load = engine.resolveRemote.bind(engine);
  engine.resolveRemote = async (url, chain, span, manifest, base, composition) => {
    const target = new URL(url, base);
    // The runtime already asks before it contacts another origin.
    if (target.origin !== new URL(base).origin) return load(url, chain, span, manifest, base, composition);
    const label = engine.top?.network?.linkLabels?.[url] || target.pathname.split("/").pop();
    return {
      // Nothing is fetched until the visitor has seen the request and agreed.
      async invoke(request, options = {}) {
        const requestText = request.user_message.text;
        const decision = await engine.requestConsent({ kind: "network", peerLabel: label, peerOrigin: target.host, requestText,
          est: { totalTokens: Math.round((requestText.length + 300) / 4) * 2, costText: null } }, options.composition);
        if (decision !== "allow") {
          return { result: `The user declined to contact ${label}. Proceed without it and note that to the user.`, slyData: {} };
        }
        let session;
        try {
          session = await load(url, chain, span, manifest, base, options.composition ?? composition);
        } catch (error) {
          if (error.code === "PEER_ORIGIN_DECLINED") return { result: error.message, slyData: {} };
          throw error;
        }
        return session.invoke(request, options);
      }
    };
  };
}

// Asks one question in a dialog. Resolves to true only for the confirm button.
export function openDialog({ title, sentence, details, exact, confirm, decline }) {
  return new Promise((resolve) => {
    const make = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
    const dialog = document.createElement("dialog");
    dialog.className = "modal assistant-review";
    const heading = make("h2", title);
    heading.id = "assistant-review-title";
    dialog.setAttribute("aria-labelledby", heading.id);
    // Start on the heading, so a stray Enter confirms nothing.
    heading.tabIndex = -1;
    heading.autofocus = true;
    const list = document.createElement("dl");
    for (const [label, value] of Object.entries(details)) list.append(make("dt", label), make("dd", String(value)));
    const technical = document.createElement("details");
    technical.append(make("summary", "Exact action"), make("pre", exact));
    const buttons = document.createElement("div");
    buttons.className = "modal-actions";
    const no = make("button", decline), yes = make("button", confirm);
    no.className = "btn ghost";
    yes.className = "btn primary";
    no.addEventListener("click", () => dialog.close("no"));
    yes.addEventListener("click", () => dialog.close("yes"));
    dialog.addEventListener("close", () => {
      dialog.remove();
      if (!document.activeElement || document.activeElement === document.body) document.querySelector("#ns-input")?.focus();
      resolve(dialog.returnValue === "yes");
    });
    buttons.append(no, yes);
    dialog.append(heading, make("p", sentence), list, technical, buttons);
    document.body.append(dialog);
    dialog.showModal();
  });
}

export async function mountAssistant({ siteBase, greeting, review }) {
  const status = document.querySelector("#assistant-status");
  try {
    const { boot } = await import("./runtime/index.js");
    const { engine } = await boot("#agent-app", { originUrl: siteBase, sandboxWorkerUrl: new URL("./runtime/sandbox-worker.js", import.meta.url).href });
    askBeforeSameOriginPartners(engine);
    if (review) {
      const runtimeReview = engine.onActionConfirm;
      engine.onActionConfirm = (items) => review(items, runtimeReview);
    }
    status.textContent = needsKey(engine)
      ? "Add your own AI provider key in AI model settings below to use the assistant."
      : "Assistant connected.";
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first && !needsKey(engine)) first.textContent = greeting;
    return engine;
  } catch (error) {
    status.textContent = "The assistant could not load. The rest of the page still works.";
    console.error("Assistant startup failed", error);
    return null;
  }
}
