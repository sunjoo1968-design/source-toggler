// Resolve an overlay against OBS, never the channel stored by older editors.
function overlayChannel(data, action) {
  const view = action.view || "";
  const channels = data?.[view ? view + "_downstream_keyers" : "downstream_keyers"] || data?.downstream_keyers || [];
  const matches = channels.filter(k => k.name && k.scenes?.some(s => s.name === action.scene));
  return matches.find(k => k.scene === action.scene) || matches[0];
}
module.exports = { overlayChannel };
