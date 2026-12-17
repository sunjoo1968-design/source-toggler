// This plugin never uploads ATEM multiview labels. Do not load native font binaries.
exports.NewFace = () => {
  throw Error("Font uploads not supported");
};
