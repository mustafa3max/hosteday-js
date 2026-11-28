/**
 * Represents the currently authenticated HosteDay user with alias normalization.
 */

export interface HostedayUserInit {
  id: string;
  email?: string | null;
  displayName?: string | null;
  emailVerified?: boolean;
  photoUrl?: string | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
  data?: Record<string, unknown> | null;
}

export class HostedayUser {
  public readonly id: string;
  public readonly email: string | null;
  public readonly displayName: string | null;
  public readonly emailVerified: boolean;
  public readonly photoUrl: string | null;
  public readonly createdAt: Date | null;
  public readonly updatedAt: Date | null;
  public readonly data: Readonly<Record<string, unknown>>;

  constructor(init: HostedayUserInit) {
    this.id = init.id;
    this.email = init.email ?? null;
    this.displayName = init.displayName ?? null;
    this.emailVerified = init.emailVerified ?? false;
    this.photoUrl = init.photoUrl ?? null;
    this.createdAt = init.createdAt ?? null;
    this.updatedAt = init.updatedAt ?? null;
    this.data = Object.freeze(init.data ? { ...init.data } : {});
    Object.freeze(this);
  }

  get name(): string | null {
    return this.displayName;
  }

  get avatarUrl(): string | null {
    return this.photoUrl;
  }

  get isEmailVerified(): boolean {
    return this.emailVerified;
  }

  get hasEmail(): boolean {
    return Boolean(this.email && this.email.trim());
  }

  get hasDisplayName(): boolean {
    return Boolean(this.displayName && this.displayName.trim());
  }

  get hasPhotoUrl(): boolean {
    return Boolean(this.photoUrl && this.photoUrl.trim());
  }

  static fromJSON(payload: Record<string, unknown>): HostedayUser {
    const normalized = { ...payload };
    const userId = firstText(normalized, ["id", "user_id", "uuid"]);
    if (!userId) {
      throw new Error("Hosteday user response does not include an id.");
    }

    return new HostedayUser({
      id: userId,
      email: firstText(normalized, ["email"]),
      displayName: firstText(normalized, [
        "name",
        "display_name",
        "displayName",
        "full_name",
        "fullName",
      ]),
      emailVerified: parseEmailVerified(normalized),
      photoUrl: firstText(normalized, [
        "avatar_url",
        "avatarUrl",
        "avatar",
        "photo_url",
        "photoUrl",
        "image",
        "image_url",
        "imageUrl",
      ]),
      createdAt: firstDate(normalized, ["created_at", "createdAt"]),
      updatedAt: firstDate(normalized, ["updated_at", "updatedAt"]),
      data: normalized,
    });
  }

  toJSON(): Record<string, unknown> {
    const result: Record<string, unknown> = { ...this.data };
    result["id"] = this.id;
    if (this.email !== null) {
      result["email"] = this.email;
    }
    if (this.displayName !== null) {
      result["name"] = this.displayName;
    }
    result["email_verified"] = this.emailVerified;
    if (this.photoUrl !== null) {
      result["avatar_url"] = this.photoUrl;
    }
    if (this.createdAt !== null) {
      result["created_at"] = this.createdAt.toISOString();
    }
    if (this.updatedAt !== null) {
      result["updated_at"] = this.updatedAt.toISOString();
    }
    return result;
  }

  copyWith(overrides: Partial<HostedayUserInit>): HostedayUser {
    return new HostedayUser({
      id: overrides.id !== undefined ? overrides.id : this.id,
      email: overrides.email !== undefined ? overrides.email : this.email,
      displayName: overrides.displayName !== undefined ? overrides.displayName : this.displayName,
      emailVerified:
        overrides.emailVerified !== undefined ? overrides.emailVerified : this.emailVerified,
      photoUrl: overrides.photoUrl !== undefined ? overrides.photoUrl : this.photoUrl,
      createdAt: overrides.createdAt !== undefined ? overrides.createdAt : this.createdAt,
      updatedAt: overrides.updatedAt !== undefined ? overrides.updatedAt : this.updatedAt,
      data: overrides.data !== undefined ? overrides.data : { ...this.data },
    });
  }
}

function firstText(values: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = values[key];
    if (value === null || value === undefined) {
      continue;
    }
    const text = String(value).trim();
    if (text) {
      return text;
    }
  }
  return null;
}

function firstDate(values: Record<string, unknown>, keys: readonly string[]): Date | null {
  for (const key of keys) {
    const parsed = toDate(values[key]);
    if (parsed !== null) {
      return parsed;
    }
  }
  return null;
}

function parseEmailVerified(values: Record<string, unknown>): boolean {
  const direct = values["email_verified"] ?? values["emailVerified"];
  if (toBool(direct)) {
    return true;
  }
  const verifiedAt = values["email_verified_at"] ?? values["emailVerifiedAt"];
  if (verifiedAt === null || verifiedAt === undefined) {
    return false;
  }
  if (typeof verifiedAt === "string") {
    return Boolean(verifiedAt.trim());
  }
  return true;
}

function toBool(value: unknown): boolean {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return value !== 0;
  }
  if (value === null || value === undefined) {
    return false;
  }
  const lower = String(value).trim().toLowerCase();
  return lower === "true" || lower === "1" || lower === "yes";
}

function toDate(value: unknown): Date | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) {
      return null;
    }
    const d = new Date(text);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}
