// Use the same UDP implementation in-process. No external worker files in the plugin.
const { AtemSocketChild } = require("atem-connection/dist/lib/atemSocketChild");
exports.threadedClass = async (file, name, args) => {
  if (name !== "AtemSocketChild") throw Error("Invalid ATEM transport");
  return new AtemSocketChild(...args);
};
exports.ThreadedClassManager = {
  onEvent() {},
  async destroy(socket) {
    await socket.disconnect();
  },
};
