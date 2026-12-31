// Added by TripMesh (MIT). Not part of the upstream runtime; see UPSTREAM-NOTICE.md.
//
// A partner's published files may name other addresses: its network file, its tool bundle,
// a REST tool. The visitor's yes covers one exact origin, so each other origin gets its
// own question before any contact, and a redirect is refused, because the browser would
// contact its target before anyone could ask.
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export class PeerBoundary {
  /**
   * :param approvedUrl: An address on the origin the visitor agreed to.
   * :param ask: async (host, what) => "allow" or anything else, which means no.
   */
  constructor(approvedUrl, ask) {
    this.approved = new Set([PeerBoundary.checked(approvedUrl).origin]);
    this.ask = ask;
  }

  /** Parse an address, and refuse plain http (except loopback) and URL credentials. */
  static checked(url) {
    const target = new URL(url);
    if (target.protocol !== "https:" && !(target.protocol === "http:" && LOOPBACK.has(target.hostname))) {
      throw new Error(`Refused ${target.host}: partner files must use https.`);
    }
    if (target.username || target.password) {
      throw new Error(`Refused ${target.host}: a partner address may not contain credentials.`);
    }
    return target;
  }

  /** Make sure the visitor agreed to this address's origin, or throw before any contact. */
  async allow(url, what) {
    const target = PeerBoundary.checked(url);
    if (this.approved.has(target.origin)) return;
    if (await this.ask(target.host, what) !== "allow") {
      const error = new Error(`The user declined to contact ${target.host} (${what}). Nothing was sent there. Continue without it.`);
      error.code = "PEER_ORIGIN_DECLINED";
      throw error;
    }
    this.approved.add(target.origin);
  }

  /** Read one public file: approved origin only, no cookies, no redirects. */
  async fetch(url, what, options = {}) {
    await this.allow(url, what);
    return fetch(url, { ...options, credentials: "omit", redirect: "error" });
  }
}
