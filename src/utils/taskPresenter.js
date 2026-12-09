export function presentTask(task) {
  const result = task.toObject ? task.toObject() : { ...task };
  result.attachments = (result.attachments || []).map(attachment => {
    const { url, publicId, resourceType, deliveryType, format, ...safeAttachment } = attachment;
    return {
      ...safeAttachment,
      downloadPath: `/tasks/${result._id}/attachments/${attachment._id}/content`
    };
  });
  return result;
}
