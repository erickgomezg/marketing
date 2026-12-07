export class PhotobookPortalService {
  constructor({ repository, passwordHasher, tokenService, storage }) {
    Object.assign(this, { repository, passwordHasher, tokenService, storage });
  }

  async login(username, password) {
    const normalizedUsername = typeof username === 'string' ? username.trim().slice(0, 80) : '';
    const validPassword = typeof password === 'string' && password.length >= 1 && password.length <= 256;
    const candidatePassword = typeof password === 'string' && password.length <= 256 ? password : 'invalid-password';
    const access = normalizedUsername
      ? await this.repository.lookupAccess(normalizedUsername)
      : null;
    const verified = access
      ? await this.passwordHasher.verify(access.password_hash, candidatePassword)
      : (await this.passwordHasher.hash(candidatePassword), false);
    if (!access || !validPassword || !verified) {
      if (normalizedUsername) await this.repository.loginFailure(normalizedUsername);
      throw Object.assign(new Error('Invalid credentials'), { code: 'PHOTOBOOK_INVALID_CREDENTIALS' });
    }
    await this.repository.loginSuccess(access.access_id);
    const token = this.tokenService.issue({
      accessId: access.access_id, sessionId: access.session_id, version: access.credential_version,
    });
    return { token, expiresIn: this.tokenService.lifetimeSeconds() };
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
