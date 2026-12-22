import { DurableObject } from "cloudflare:workers";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/ws" || request.headers.get("Upgrade") !== "websocket")
      return new Response("Tidak ditemukan", { status: 404 });
    const room = (url.searchParams.get("room") || "utama").slice(0, 20);
    return env.ROOM.getByName(room).fetch(request);
  },
};

export class Room extends DurableObject {
  async fetch(request) {
    const token = new URL(request.url).searchParams.get("token");
    if (!token || token.length > 50) return new Response("Token salah", { status: 400 });
    const kursi = (await this.ctx.storage.get("kursi")) || {};
    let warna = kursi.w === token ? "w" : kursi.b === token ? "b" : null;
    if (!warna) {
      warna = !kursi.w ? "w" : !kursi.b ? "b" : "p";
      if (warna !== "p") {
        kursi[warna] = token;
        await this.ctx.storage.put("kursi", kursi);
      }
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ warna });
    server.send(JSON.stringify({ t: "masuk", warna, state: await this.ctx.storage.get("state") }));
    this.hadir();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, pesan) {
    if (typeof pesan !== "string" || pesan.length > 30000) return;
    if (ws.deserializeAttachment().warna === "p") return;
    let m;
    try { m = JSON.parse(pesan); } catch { return; }
    if (m?.t === "state" && m.s) await this.ctx.storage.put("state", m.s);
    else if (!(m?.t === "say" && typeof m.tx === "string" && m.tx.length <= 40)) return;
    for (const lain of this.ctx.getWebSockets())
      if (lain !== ws) try { lain.send(pesan); } catch {}
  }

  webSocketClose(ws) { this.hadir(ws); }

  hadir(keluar) {
    const semua = this.ctx.getWebSockets().filter((w) => w !== keluar);
    const warna = semua.map((w) => w.deserializeAttachment().warna);
    const data = JSON.stringify({ t: "hadir", lengkap: warna.includes("w") && warna.includes("b") });
    for (const w of semua) try { w.send(data); } catch {}
  }
}
