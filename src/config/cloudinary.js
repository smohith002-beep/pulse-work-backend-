import { v2 as cloudinary } from 'cloudinary';

export function configureCloudinary() {
  if (!process.env.CLOUDINARY_CLOUD_NAME) return;
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });
}

export { cloudinary };

export function getAttachmentDeliveryUrl(attachment) {
  let resourceType = attachment.resourceType;
  if (!resourceType) {
    resourceType = attachment.mimeType && attachment.mimeType.startsWith('image/') ? 'image' : 'raw';
  }
  if (!attachment.publicId) {
    const url = new URL(attachment.url);
    if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com') {
      throw Object.assign(new Error('Attachment storage URL is invalid'), { statusCode: 502 });
    }
    return url.toString();
  }
  const deliveryType = attachment.deliveryType || 'upload';
  return cloudinary.url(attachment.publicId, {
    secure: true,
    sign_url: deliveryType === 'authenticated',
    type: deliveryType,
    resource_type: resourceType,
    format: attachment.format
  });
}
