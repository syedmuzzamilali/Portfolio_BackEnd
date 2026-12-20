// Legacy entries without an explicit visibility flag were published by default.
module.exports = function publicAttachments(document) {
  const content = document.toObject();
  for (const field of ['reports', 'files']) {
    if (Array.isArray(content[field])) {
      content[field] = content[field].filter(item => item.visible !== false);
    }
  }
  return content;
};
