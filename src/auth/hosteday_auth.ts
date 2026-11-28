/**
 * Firebase-style authentication service for HosteDay with reactive state streams
 * and guaranteed local session clearing on sign-out.
 */

import type { HostedayConfig } from "../config/hosteday_config.js";
import { ObservableState, type StateListener } from "../connectivity/observable_state.js";
import { HostedayAuthException, HostedayException } from "../exceptions/index.js";
import type { HostedayHttpClient } from "../http/hosteday_http_client.js";
import { type HostedayAuthStorage, HostedayAuthStorageKeys } from "./hosteday_auth_storage.js";
import { HostedaySession } from "./hosteday_session.js";
import { HostedayUser } from "./hosteday_user.js";

const SUPPORTED_AVATAR_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);

export interface HostedayUserCredential {
  readonly user: HostedayUser;
  readonly session: HostedaySession;
  readonly isNewUser: boolean;
}

export interface HostedayAuthOptions {
  config: HostedayConfig;
  http: HostedayHttpClient;
  storage: HostedayAuthStorage;
  onSessionCleared?: () => Promise<void> | void;
  onBeforeSignOut?: () => Promise<void> | void;
  onSessionActivated?: (user: HostedayUser) => Promise<void> | void;
}

export class HostedayAuth {
  public readonly config: HostedayConfig;
  public readonly http: HostedayHttpClient;
  public readonly storage: HostedayAuthStorage;

  private readonly _onSessionCleared?: () => Promise<void> | void;
  private readonly _onBeforeSignOut?: () => Promise<void> | void;
  private readonly _onSessionActivated?: (user: HostedayUser) => Promise<void> | void;

  private readonly _authState = new ObservableState<HostedayUser | null>(null);
  private readonly _idTokenState = new ObservableState<HostedayUser | null>(null);
  private readonly _userState = new ObservableState<HostedayUser | null>(null);

  private _currentSession: HostedaySession | null = null;
  private _initialized = false;
  private _disposed = false;

  constructor(options: HostedayAuthOptions) {
    this.config = options.config;
    this.http = options.http;
    this.storage = options.storage;
    this._onSessionCleared = options.onSessionCleared;
    this._onBeforeSignOut = options.onBeforeSignOut;
    this._onSessionActivated = options.onSessionActivated;
  }

  get isInitialized(): boolean {
    return this._initialized;
  }

  get currentUser(): HostedayUser | null {
    return this._currentSession?.user ?? null;
  }

  get currentSession(): HostedaySession | null {
    return this._currentSession;
  }

  /** Restores any persisted session; automatically purges expired or corrupted data. */
  async initialize(): Promise<void> {
    if (this._initialized) {
      return;
    }

    const serialized = await this.storage.read(HostedayAuthStorageKeys.SESSION);
    if (serialized && serialized.trim()) {
      try {
        const decoded: unknown = JSON.parse(serialized);
        if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
          throw new Error("Stored Hosteday session is not a JSON object.");
        }
        const session = HostedaySession.fromJSON(decoded as Record<string, unknown>);
        if (session.isExpired) {
          await this.removePersistedSession();
        } else {
          this._currentSession = session;
          this._authState.emit(session.user);
          this._idTokenState.emit(session.user);
          this._userState.emit(session.user);
        }
      } catch {
        await this.removePersistedSession();
      }
    }

    this._initialized = true;
  }

  /** Async stream emitting current auth state immediately, then on sign-in/sign-out/delete. */
  authStateChanges(): AsyncIterableIterator<HostedayUser | null> {
    return this._authState.stream({ replayCurrent: true });
  }

  /** Callback subscription for auth state changes with immediate replay. */
  onAuthStateChanged(listener: StateListener<HostedayUser | null>): () => void {
    return this._authState.subscribe(listener, { replayCurrent: true });
  }

  /** Async stream emitting current user immediately, then on auth or token changes. */
  idTokenChanges(): AsyncIterableIterator<HostedayUser | null> {
    return this._idTokenState.stream({ replayCurrent: true });
  }

  /** Callback subscription for ID token changes with immediate replay. */
  onIdTokenChanged(listener: StateListener<HostedayUser | null>): () => void {
    return this._idTokenState.subscribe(listener, { replayCurrent: true });
  }

  /** Async stream emitting current user immediately, then on auth, profile update, or reload. */
  userChanges(): AsyncIterableIterator<HostedayUser | null> {
    return this._userState.stream({ replayCurrent: true });
  }

  /** Callback subscription for user changes with immediate replay. */
  onUserChanged(listener: StateListener<HostedayUser | null>): () => void {
    return this._userState.subscribe(listener, { replayCurrent: true });
  }

  async getAccessToken(): Promise<string | null> {
    await this.ensureInitialized();
    return this._currentSession?.accessToken ?? null;
  }

  async signInWithEmailAndPassword(options: {
    email: string;
    password: string;
  }): Promise<HostedayUserCredential> {
    HostedayAuth.validateEmailAndPassword(options.email, options.password);
    return this.authenticate({
      path: this.config.signInPath,
      body: { email: options.email.trim(), password: options.password },
      isNewUser: false,
    });
  }

  async createUserWithEmailAndPassword(options: {
    email: string;
    password: string;
    additionalData?: Record<string, unknown>;
  }): Promise<HostedayUserCredential> {
    HostedayAuth.validateEmailAndPassword(options.email, options.password);
    const body: Record<string, unknown> = {
      ...(options.additionalData ?? {}),
      email: options.email.trim(),
      password: options.password,
      password_confirmation: options.password,
    };
    return this.authenticate({
      path: this.config.signUpPath,
      body,
      isNewUser: true,
    });
  }

  async sendPasswordResetEmail(options: {
    email: string;
    additionalData?: Record<string, unknown>;
  }): Promise<void> {
    if (!options.email.trim()) {
      throw new HostedayAuthException("An email address is required.", {
        code: "invalid-email",
      });
    }
    const body: Record<string, unknown> = {
      ...(options.additionalData ?? {}),
      email: options.email.trim(),
    };
    try {
      await this.http.post(this.config.sendPasswordResetEmailPath, { body });
    } catch (err) {
      if (err instanceof HostedayException) {
        throw HostedayAuthException.fromHostedayException(err);
      }
      throw err;
    }
  }

  async sendCurrentUserPasswordResetEmail(): Promise<void> {
    await this.ensureInitialized();
    this.requireSignedInUser();
    try {
      await this.http.post(this.config.sendCurrentUserPasswordResetEmailPath, {
        withAuth: true,
      });
    } catch (err) {
      if (err instanceof HostedayException) {
        throw HostedayAuthException.fromHostedayException(err);
      }
      throw err;
    }
  }

  async reload(): Promise<HostedayUser> {
    await this.ensureInitialized();
    this.requireSignedInUser();
    try {
      const response = await this.http.get(this.config.currentUserPath, { withAuth: true });
      const userPayload = HostedayAuth.extractUserPayload(response);
      const user = HostedayUser.fromJSON(userPayload);
      await this.replaceCurrentUser(user);
      return user;
    } catch (err) {
      if (err instanceof HostedayException) {
        throw HostedayAuthException.fromHostedayException(err);
      }
      if (err instanceof Error) {
        throw new HostedayAuthException(err.message, {
          code: "malformed-auth-response",
          error: err,
        });
      }
      throw err;
    }
  }

  async updateProfile(options: { name: string }): Promise<HostedayUser> {
    await this.ensureInitialized();
    this.requireSignedInUser();
    const normalizedName = options.name.trim();
    if (!normalizedName) {
      throw new HostedayAuthException("The user name cannot be empty.", {
        code: "invalid-name",
      });
    }
    try {
      const response = await this.http.put(this.config.updateUserPath, {
        withAuth: true,
        body: { name: normalizedName },
      });
      const userPayload = HostedayAuth.tryExtractUserPayload(response);
      if (!userPayload) {
        return this.reload();
      }
      const user = HostedayUser.fromJSON(userPayload);
      await this.replaceCurrentUser(user);
      return user;
    } catch (err) {
      if (err instanceof HostedayException) {
        throw HostedayAuthException.fromHostedayException(err);
      }
      throw err;
    }
  }

  async updateAvatar(options: {
    data: Uint8Array | ArrayBuffer;
    extension: string;
  }): Promise<HostedayUser> {
    await this.ensureInitialized();
    this.requireSignedInUser();

    const bytes =
      options.data instanceof Uint8Array ? options.data : new Uint8Array(options.data);
    if (bytes.byteLength === 0) {
      throw new HostedayAuthException("Avatar image bytes cannot be empty.", {
        code: "invalid-avatar-bytes",
      });
    }

    const normalizedExt = HostedayAuth.normalizeAvatarExtension(options.extension);
    const encoded = bytesToBase64(bytes);

    try {
      const response = await this.http.post(this.config.updateUserAvatarPath, {
        withAuth: true,
        body: { bytes: encoded, extension: normalizedExt },
      });
      const userPayload = HostedayAuth.tryExtractUserPayload(response);
      if (userPayload) {
        const user = HostedayUser.fromJSON(userPayload);
        await this.replaceCurrentUser(user);
        return user;
      }
      return this.reload();
    } catch (err) {
      if (err instanceof HostedayException) {
        throw HostedayAuthException.fromHostedayException(err);
      }
      throw err;
    }
  }

  async sendEmailVerification(): Promise<void> {
    await this.ensureInitialized();
    this.requireSignedInUser();
    try {
      await this.http.post(this.config.sendEmailVerificationNotificationPath, {
        withAuth: true,
      });
    } catch (err) {
      if (err instanceof HostedayException) {
        throw HostedayAuthException.fromHostedayException(err);
      }
      throw err;
    }
  }

  async deleteUser(): Promise<void> {
    await this.ensureInitialized();
    this.requireSignedInUser();
    try {
      await this.http.request({
        method: "DELETE",
        path: this.config.deleteUserPath,
        withAuth: true,
      });
      await this.clearLocalSession(true);
    } catch (err) {
      if (err instanceof HostedayException) {
        throw HostedayAuthException.fromHostedayException(err);
      }
      throw err;
    }
  }

  /** Signs out remotely and ALWAYS clears the local session even if remote logout fails. */
  async signOut(): Promise<void> {
    await this.ensureInitialized();

    if (this._onBeforeSignOut) {
      try {
        await this._onBeforeSignOut();
      } catch {
        // Non-blocking hook
      }
    }

    let remoteError: unknown = null;
    if (this._currentSession !== null) {
      try {
        await this.http.post(this.config.signOutPath, { withAuth: true });
      } catch (err) {
        remoteError = err;
      }
    }

    await this.clearLocalSession(true);

    if (remoteError instanceof HostedayException) {
      throw HostedayAuthException.fromHostedayException(remoteError);
    }
    if (remoteError !== null) {
      throw remoteError;
    }
  }

  async dispose(): Promise<void> {
    if (this._disposed) {
      return;
    }
    this._disposed = true;
    this._authState.close();
    this._idTokenState.close();
    this._userState.close();
  }

  private async authenticate(options: {
    path: string;
    body: Record<string, unknown>;
    isNewUser: boolean;
  }): Promise<HostedayUserCredential> {
    await this.ensureInitialized();
    try {
      const response = await this.http.post(options.path, {
        body: options.body,
        withAuth: false,
      });
      const session = HostedaySession.fromAuthResponse(response);
      await this.activateSession(session);
      return {
        user: session.user,
        session,
        isNewUser: options.isNewUser,
      };
    } catch (err) {
      if (err instanceof HostedayException) {
        throw HostedayAuthException.fromHostedayException(err);
      }
      if (err instanceof Error) {
        throw new HostedayAuthException(err.message, {
          code: "malformed-auth-response",
          error: err,
        });
      }
      throw err;
    }
  }

  private async activateSession(session: HostedaySession): Promise<void> {
    await this.persistSession(session);
    this._currentSession = session;
    this._authState.emit(session.user);
    this._idTokenState.emit(session.user);
    this._userState.emit(session.user);

    if (this._onSessionActivated) {
      try {
        await this._onSessionActivated(session.user);
      } catch {
        // Non-blocking hook
      }
    }
  }

  private async replaceCurrentUser(user: HostedayUser): Promise<void> {
    if (this._currentSession === null) {
      throw new HostedayAuthException("No authenticated user is available.", {
        code: "no-current-user",
      });
    }
    const updated = this._currentSession.copyWith({ user });
    await this.persistSession(updated);
    this._currentSession = updated;
    this._userState.emit(user);
  }

  private async clearLocalSession(emitEvents: boolean): Promise<void> {
    const hadSession = this._currentSession !== null;
    await this.removePersistedSession();
    this._currentSession = null;

    if (emitEvents && hadSession) {
      this._authState.emit(null);
      this._idTokenState.emit(null);
      this._userState.emit(null);
    }

    if (hadSession && this._onSessionCleared) {
      try {
        await this._onSessionCleared();
      } catch {
        // Non-blocking hook
      }
    }
  }

  private async persistSession(session: HostedaySession): Promise<void> {
    await this.storage.write(HostedayAuthStorageKeys.SESSION, JSON.stringify(session.toJSON()));
    await this.storage.write(HostedayAuthStorageKeys.ACCESS_TOKEN, session.accessToken);
  }

  private async removePersistedSession(): Promise<void> {
    await this.storage.delete(HostedayAuthStorageKeys.SESSION);
    await this.storage.delete(HostedayAuthStorageKeys.ACCESS_TOKEN);
  }

  private async ensureInitialized(): Promise<void> {
    if (!this._initialized) {
      await this.initialize();
    }
  }

  private requireSignedInUser(): void {
    if (this._currentSession === null) {
      throw new HostedayAuthException("This operation requires an authenticated user.", {
        code: "no-current-user",
      });
    }
  }

  private static validateEmailAndPassword(email: string, password: string): void {
    if (!email.trim()) {
      throw new HostedayAuthException("An email address is required.", {
        code: "invalid-email",
      });
    }
    if (!password) {
      throw new HostedayAuthException("A password is required.", {
        code: "wrong-password",
      });
    }
  }

  private static extractUserPayload(response: Record<string, unknown>): Record<string, unknown> {
    const payload = HostedayAuth.tryExtractUserPayload(response);
    if (!payload) {
      throw new Error("User response does not include a user object.");
    }
    return payload;
  }

  private static tryExtractUserPayload(
    response: Record<string, unknown>,
  ): Record<string, unknown> | null {
    const root = { ...response };
    const data =
      root["data"] && typeof root["data"] === "object" && !Array.isArray(root["data"])
        ? (root["data"] as Record<string, unknown>)
        : null;

    if (root["user"] && typeof root["user"] === "object" && !Array.isArray(root["user"])) {
      return { ...(root["user"] as Record<string, unknown>) };
    }
    if (
      data &&
      data["user"] &&
      typeof data["user"] === "object" &&
      !Array.isArray(data["user"])
    ) {
      return { ...(data["user"] as Record<string, unknown>) };
    }
    if (data && HostedayAuth.looksLikeUser(data)) {
      return { ...data };
    }
    if (HostedayAuth.looksLikeUser(root)) {
      return root;
    }
    return null;
  }

  private static looksLikeUser(value: Record<string, unknown>): boolean {
    return "id" in value || "user_id" in value || "uuid" in value;
  }

  private static normalizeAvatarExtension(extension: string): string {
    let normalized = extension.trim().toLowerCase();
    if (normalized.startsWith(".")) {
      normalized = normalized.slice(1);
    }
    if (!SUPPORTED_AVATAR_EXTENSIONS.has(normalized)) {
      throw new HostedayAuthException(
        `Unsupported avatar extension: ${extension}. Supported extensions are jpg, jpeg, png, and webp.`,
        { code: "invalid-avatar-extension" },
      );
    }
    return normalized;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}
