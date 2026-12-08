export class PhotobookPortalService {
  constructor({ repository, passwordHasher, tokenService, storage }) {
    Object.assign(this, { repository, passwordHasher, tokenService, storage });
  }

  async login(publicSlug, password) {
    const validSlug = typeof publicSlug === 'string' && /^\\d{13}$/.test(publicSlug);
    const validPassword = typeof password === 'string' && /^[a-z0-9]{10}$/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password);
    const candidatePassword = typeof password === 'string' && password.length <= 256 ? password : 'invalidpass';
    const access = validSlug ? await this.repository.lookupAccess(publicSlug) : null;
    const verified = access
      ? await this.passwordHasher.verify(access.password_hash, candidatePassword)
      : (await this.passwordHasher.hash(candidatePassword), false);
    if (!access || !validPassword || !verified) {
      if (validSlug) await this.repository.loginFailure(publicSlug);
      throw Object.assign(new Error('Invalid credentials'), { code: 'PHOTOBOOK_INVALID_CREDENTIALS' });
    }
    await this.repository.loginSuccess(access.access_id);
    const token = this.tokenService.issue({
      accessId: access.access_id, sessionId: access.session_id, version: access.credential_version, publicSlug,
    });
    return { token, expiresIn: this.tokenService.lifetimeSeconds() };
  }

  async getPublicCover(publicSlug) {
    const cover = await this.repository.getPublicCover(publicSlug);
    if (!cover) throw Object.assign(new Error('Gallery not found'), { code: 'PHOTOBOOK_NOT_FOUND' });
    return {
      title: cover.title,
      description: cover.description || '',
      coverPhoto: cover.object_key ? {
        filename: cover.original_filename, contentType: cover.content_type,
        url: await this.storage.presignedGet(cover.object_key, 120),
      } : null,
    };
  }
  async listGallery(claims) {
    const rows = await this.repository.listGallery(claims);
    return Promise.all(rows.map(async (photo) => ({
      photoId: photo.photo_id,
      filename: photo.original_filename,
      contentType: photo.content_type,
      sizeBytes: Number(photo.size_bytes),
      createdAt: photo.created_at,
      url: await this.storage.presignedGet(photo.object_key, 300),
    })));
  }

  async getGalleryPhoto(claims, photoId) {
    const photo = await this.repository.getGalleryPhoto({ ...claims, photoId });
    if (!photo) throw Object.assign(new Error('Photo not found'), { code: 'PHOTOBOOK_NOT_FOUND' });
    return {
      photoId: photo.photo_id,
      filename: photo.original_filename,
      contentType: photo.content_type,
      sizeBytes: Number(photo.size_bytes),
      url: await this.storage.presignedGet(photo.object_key, 300),
    };
  }
}
