// What each problem with the ROLL printer (Bixolon SRP-275III, an impact printer
// on 76mm WET-STRENGTH paper, on the shop network) means, in words for counter staff,
// and what to do.
//
// Receipts and garment tags share ONE roll, and the tags go through cleaning
// with the garment, so the roll must be 76mm wet-strength paper. Plain paper
// tags fall apart in the wash and the garment loses its number.
// Shared by the warning banner on every page, the Settings page, the print
// agent's console window, and the fault emails. Safe to import in the browser.
//
// The print agent asks the printer for its status over the network (ESC/POS
// "DLE EOT") and reports one of these states.

export const PRINTER_HELP = {
  ok: { severity: "ok", title: "Printer ready", steps: [] },
  // Printer answers on the network but does not report status (some cheaper models).
  ok_unverified: { severity: "ok", title: "Printer connected", steps: [] },
  paper_low: {
    severity: "warn",
    title: "Printer paper is nearly finished",
    steps: ["Have a new 76mm WET-STRENGTH roll ready (never plain paper, never thermal).", "Swap it at the next quiet moment — receipts still print for now."],
  },
  paper_out: {
    severity: "error",
    title: "Printer is OUT OF PAPER",
    steps: [
      "Open the printer cover.",
      "Put in a new 76mm WET-STRENGTH roll (never plain paper: the garment tags go through cleaning), paper coming off the BOTTOM of the roll toward you.",
      "Feed the end through as shown inside the cover, pull a little out, and close the cover firmly.",
      "Waiting receipts will print by themselves.",
    ],
  },
  cover_open: {
    severity: "error",
    title: "Printer cover is OPEN",
    steps: ["Close the printer cover firmly until it clicks.", "Waiting receipts will print by themselves."],
  },
  cutter_error: {
    severity: "error",
    title: "Printer paper is JAMMED (cutter error)",
    steps: [
      "Switch the printer OFF.",
      "Open the cover and gently remove any torn or jammed paper.",
      "Close the cover and switch the printer back ON.",
      "Wait 30 seconds — waiting receipts will print by themselves.",
    ],
  },
  error: {
    severity: "error",
    title: "Printer reports a fault",
    steps: [
      "Switch the printer OFF, wait 10 seconds, switch it back ON.",
      "Check the cover is closed and there is paper.",
      "If the error light stays on, the printer needs servicing — tell the manager.",
    ],
  },
  offline: {
    severity: "error",
    title: "Printer is offline",
    steps: [
      "Check there is paper and the cover is closed.",
      "Press the FEED button once.",
      "If that does not help, switch the printer OFF and ON again.",
    ],
  },
  unreachable: {
    severity: "error",
    title: "Printer is NOT ANSWERING on the network",
    steps: [
      "Check the printer is switched ON (power light lit).",
      "Check the network cable is plugged in at both ends (or the printer's WiFi light is on).",
      "Switch the printer OFF, wait 10 seconds, switch it ON, then wait 1 minute.",
      "Check the shop router/WiFi box is on.",
      "Still not working? Its IP address may have changed: hold FEED while switching the printer on to print its settings page, and tell the manager the IP address shown.",
    ],
  },
  unknown: {
    severity: "warn",
    title: "Printer status unknown",
    steps: ["The print agent has not reported the printer yet. Check the till PC is on: the agent starts with Windows."],
  },
};

export const AGENT_OFFLINE_HELP = {
  severity: "error",
  title: "The printer agent is NOT RUNNING",
  steps: [
    "Check the till PC is switched on and connected to the internet.",
    "Restart the till PC: the printer agent starts by itself with Windows.",
    "Still not working? Tell the manager (the agent can also be started with “Start Alterique printer” in the till folder).",
  ],
};

export const NETWORK_DOWN_HELP = {
  severity: "error",
  title: "NETWORK CONNECTION LOST",
  steps: [
    "This computer cannot reach the internet, so orders cannot be saved right now.",
    "Your ticket is kept — do not close this page.",
    "Check the WiFi icon on this computer, and that the shop router lights are on.",
    "Switch the router OFF, wait 30 seconds, switch it ON, and wait 2 minutes.",
    "If it stays down, write orders on paper and enter them later.",
  ],
};

export const SERVER_DOWN_HELP = {
  severity: "error",
  title: "The shop system cannot reach its database",
  steps: [
    "This is not a problem with the shop network — the manager has been emailed.",
    "Wait a minute and try again.",
    "If it continues, write orders on paper and enter them later.",
  ],
};

export function printerHelp(state) {
  return PRINTER_HELP[state] || PRINTER_HELP.unknown;
}
