// Treasury Steward dashboard — renders bot/data.json (written by every bot
// cycle from live read-only Onyx reads). No backend, no keys, no tx.
(async () => {
  const $ = (id) => document.getElementById(id);
  let data;
  try {
    const res = await fetch("data.json", { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    data = await res.json();
  } catch (err) {
    $("stale").style.display = "block";
    $("receipts").innerHTML =
      '<tr><td colspan="6">data.json belum tersedia — jalankan bot dulu (bot/ → npm run cycle).</td></tr>';
    $("latest").textContent = "—";
    return;
  }

  $("chainTag").textContent = data.chain || "onyx-1";
  $("updatedAt").textContent = data.generatedAt
    ? new Date(data.generatedAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) + " WIB"
    : "—";

  // Vault
  if (data.vaultDeployed) {
    $("vaultBalance").textContent =
      (data.vaultBalanceGnot ?? 0).toFixed(2) + " GNOT";
    $("vaultState").textContent = "realm ter-deploy";
  } else {
    $("vaultBalance").textContent = "belum deploy";
    $("vaultState").textContent = "owner 0 GNOT — menunggu klaim faucet";
    const b = $("blocked");
    b.style.display = "block";
    b.textContent =
      "Realm vault/policy/receipt belum ter-deploy (saldo owner masih 0 GNOT). Bot berjalan dalam mode dry-run terhadap data pool live sampai faucet diklaim.";
  }

  // Pool
  if (data.pool) {
    $("spotPrice").textContent =
      data.pool.spotPriceGnsPerGnot.toFixed(4) + " GNS/GNOT";
    $("poolReserves").textContent =
      `reserve ${data.pool.reserveGnot.toFixed(1)} GNOT + ${data.pool.reserveGns.toFixed(1)} GNS · tick ${data.pool.tick} · router fee ${data.pool.routerFeeBps} bps`;
  } else {
    $("spotPrice").textContent = "tidak terbaca";
  }

  // Policy
  const p = data.policy || {};
  if (p.deployed) {
    const spent = p.spentInPeriodGnot ?? 0;
    $("capLeft").textContent = (p.spendCapGnot - spent).toFixed(2) + " GNOT";
    $("policyState").textContent =
      `cap ${p.spendCapGnot} GNOT/24j · terpakai ${spent.toFixed(2)} · threshold timelock ${p.thresholdGnot} GNOT · paused: ${p.paused}`;
  } else {
    $("capLeft").textContent = p.spendCapGnot + " GNOT";
    $("policyState").textContent =
      `default dari kode realm (belum deploy) · threshold ${p.thresholdGnot} GNOT · delay ${p.delaySeconds}s`;
  }

  // Latest decision
  const latest = data.latestReceipt;
  if (latest) {
    $("latest").innerHTML =
      `<strong>#${latest.id} — ${latest.action.toUpperCase()}</strong>` +
      (latest.amountGnot ? ` · ${latest.amountGnot} GNOT${latest.direction ? " (" + latest.direction + ")" : ""}` : "") +
      (latest.priceGnsPerGnot ? ` · harga ${latest.priceGnsPerGnot.toFixed(4)} GNS/GNOT` : "") +
      (latest.simulated ? ' <span class="tag">SIMULASI</span>' : "") +
      (latest.dryRun ? ' <span class="tag">dry-run</span>' : "") +
      `<br><span class="sub">${escapeHtml(latest.reason)}</span>` +
      `<br><span class="sub">LLM: ${latest.llmProvider || "—"} / ${latest.llmModel || "—"} · ${new Date(latest.time).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</span>`;
  } else {
    $("latest").textContent = "Belum ada siklus bot.";
  }

  // Receipts table
  const rows = (data.receipts || []).map((r) => {
    const time = new Date(r.time).toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
    });
    return `<tr><td>${r.id}</td><td>${time}</td>` +
      `<td><strong>${r.action}</strong>${r.simulated ? ' <span class="tag">sim</span>' : ""}${r.dryRun ? ' <span class="tag">dry</span>' : ""}</td>` +
      `<td>${r.amountGnot ? r.amountGnot + " GNOT" + (r.quoteOut ? " → " + r.quoteOut.toFixed(2) + " GNS" : "") : "—"}</td>` +
      `<td>${r.priceGnsPerGnot ? r.priceGnsPerGnot.toFixed(4) : "—"}</td>` +
      `<td>${escapeHtml(r.reason)}</td></tr>`;
  });
  $("receipts").innerHTML = rows.length
    ? rows.join("")
    : '<tr><td colspan="6">Belum ada receipt.</td></tr>';

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[c]);
  }
})();
