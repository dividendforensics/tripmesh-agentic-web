import { mountAssistant, openDialog } from "./assistant-mount.js";
import { privateChecks } from "./site-actions.js";
import { canonicalHold } from "./private-checks.js";
import { tripStore } from "./trip-store.js";

const usd = (n) => `$${n}`;

// What the visitor sees before each of this page's own actions. Values come from the
// catalogues, not from the model. A refused action throws, so no dialog opens.
if (typeof document !== "undefined") {
  document.addEventListener("tripmesh-private-check", () => {
    const status = document.getElementById("private-check-status");
    if (status) status.textContent = "Please review your private dietary labels and the requested dishes here. No dining hold was saved.";
  });
}

const DIALOGS = {
  match_private_diet(args) {
    const result = privateChecks.diet(args);
    if (!result.ok) throw new Error(result.reason);
    return {
      title: "Share the matching dishes for this request?",
      sentence: "The assistant and your AI provider may infer dietary preferences from the matches. Your saved labels stay here.",
      details: { Dishes: args.dish_ids.join(", ") },
      confirm: "Share these matches once", decline: "Keep it private"
    };
  },
  check_private_budget(args) {
    const seen = privateChecks.beginReview(args);
    if (!seen.ok) throw new Error(seen.reason);
    const { plan, answersGiven, budgetEpoch } = seen;
    const snapshot = { plan_key: plan.plan_key, revision: seen.revision, budgetEpoch };
    return {
      title: "Tell the assistant if this plan fits your budget?",
      sentence: `It learns only yes or no for this exact plan, and so does your AI provider. ${answersGiven ? `You have already answered for ${answersGiven} previous request(s). Each answer may narrow down what your budget is.` : "Your budget itself stays on this page."}`,
      details: {
        Room: `${plan.room} (${args.room_id}), ${plan.nights} night(s), ${plan.guests} guest(s)`,
        Lodging: usd(plan.lodging_total_usd),
        Dinners: `${plan.dinners} for ${plan.guests}${plan.tags.length ? ` (${plan.tags.join(", ")})` : ""}`,
        Dining: usd(plan.dining_total_usd),
        Total: usd(plan.total_usd)
      },
      confirm: "Tell it yes or no", decline: "Keep it private",
      approved: () => {
        if (!privateChecks.approve(args, snapshot)) {
          throw new Error("The plan or budget changed while waiting for confirmation; nothing was approved.");
        }
      }
    };
  },
  save_demo_hold(args) {
    const pub = canonicalHold(args, null);
    if (!pub.ok) throw new Error(pub.reason);
    const { hold } = pub;
    const menuTags = hold.menuTags ?? null;
    const details = { Hold: hold.holdCode, Item: hold.item, Total: usd(hold.estimatedTotalUsd) };
    if (hold.peer === "hearth_table") {
      const vaultCheck = canonicalHold(args, tripStore.readVaultLocally());
      const isDuplicate = tripStore.hasHold(hold, menuTags);
      const isPending = tripStore.isHoldPending(hold, menuTags);
      details["Dietary tags"] = hold.menuTags?.length ? hold.menuTags.join(", ") : "none (unfiltered)";
      if (!vaultCheck.ok) {
        details["Local notice"] = "This dining hold does not match your local dietary labels. Confirming will not save it.";
      } else if (isDuplicate) {
        details["Local notice"] = "This identical demo hold is already saved on your board. Confirming will not add a duplicate.";
      } else if (isPending) {
        details["Local notice"] = "This identical demo hold is already awaiting confirmation. Confirming will not add a duplicate.";
      }
      return {
        title: "Save this simulated hold?",
        sentence: "It goes on your trip board. Nothing is booked or charged. Menu tags are synthetic labels only, not medical safety assurance.",
        details,
        confirm: "Save the hold", decline: "Don't save",
        allowPendingDialog: true,
        begin: (vaultCheck.ok && !isDuplicate && !isPending) ? () => tripStore.beginPendingHold(hold, menuTags) : null
      };
    }
    if (tripStore.hasHold(hold, menuTags)) {
      throw new Error("This identical demo hold is already saved on your board.");
    }
    if (tripStore.isHoldPending(hold, menuTags)) {
      throw new Error("This identical demo hold is already awaiting confirmation.");
    }
    return {
      title: "Save this simulated hold?",
      sentence: "It goes on your trip board. Nothing is booked or charged. Menu tags are synthetic labels only, not medical safety assurance.",
      details,
      confirm: "Save the hold", decline: "Don't save",
      begin: () => tripStore.beginPendingHold(hold, menuTags)
    };
  },
  add_itinerary_item(args) {
    return { title: "Add this to your itinerary?", sentence: "It goes on your trip board on this page.", details: { Day: args.day, Time: args.time ?? "Flexible", Stop: args.title }, confirm: "Add it", decline: "Don't add" };
  }
};

export async function review(items, runtimeReview, dialogImpl = openDialog) {
  const own = (item) => item.origin === location.origin && Object.hasOwn(DIALOGS, item.action);
  if (!items.some(own)) return runtimeReview(items);
  // One yes covers one action, so a form cannot bundle several private answers.
  if (items.length > 1) throw new Error("Nothing ran. Each of these needs its own confirmation, so ask for one at a time.");
  const content = DIALOGS[items[0].action](items[0].arguments);
  if (!content) return true;
  // Hold a per-plan in-flight lock while the confirmation dialog is open.
  let lock = content.begin ? content.begin() : null;
  if (lock && !lock.ok) {
    if (!content.allowPendingDialog) throw new Error(lock.reason);
    content.details = {
      ...content.details,
      "Local notice": content.details?.["Local notice"] || "This identical demo hold is already saved or awaiting confirmation. Confirming will not add a duplicate."
    };
    lock = null;
  }
  try {
    // The exact call, as the specification asks: which site, which action, which arguments.
    const { begin, approved, allowPendingDialog, ...dialogContent } = content;
    const yes = await dialogImpl({ ...dialogContent, exact: `${items[0].action} on ${items[0].origin}\n${JSON.stringify(items[0].arguments, null, 2)}` });
    if (yes) approved?.();
    return yes;
  } finally {
    lock?.release();
  }
}

if (typeof document !== "undefined" && document.querySelector("#agent-app")) {
  await mountAssistant({
    siteBase: new URL("./", import.meta.url).href,
    review,
    greeting: "I can ask Harbor Stay and Hearth Table for sample rooms and dishes, check a plan against your private budget if you agree, and add stops to your itinerary. Nothing here is a real booking."
  });
}
