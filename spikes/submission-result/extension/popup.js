const status = document.getElementById("status");

document.getElementById("export").addEventListener("click", async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const bundle = await chrome.tabs.sendMessage(tab.id, { type: "careeros-spike-export" });
    const json = JSON.stringify(bundle, null, 2);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    link.download = `s2-${bundle.meta.host}-${Date.now()}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    status.textContent = `Exported: ${bundle.dom.length} DOM, ${bundle.net.length} network records.`;
  } catch {
    status.textContent = "No spike script on this tab. Open a /problems/ page and reload it.";
  }
});
