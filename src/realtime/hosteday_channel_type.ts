/**
 * Realtime channel types and strict prefix normalization rules.
 */

export enum HostedayChannelType {
  PUBLIC = "public",
  PRIVATE = "private",
  PRESENCE = "presence",
  PRIVATE_ENCRYPTED = "private_encrypted",
}

export function normalizeChannelName(
  channelName: string,
  channelType: HostedayChannelType,
): string {
  const cleaned = channelName.trim();
  if (!cleaned) {
    throw new Error("Channel name cannot be empty.");
  }

  switch (channelType) {
    case HostedayChannelType.PUBLIC:
      if (
        cleaned.startsWith("private-") ||
        cleaned.startsWith("presence-") ||
        cleaned.startsWith("private-encrypted-")
      ) {
        throw new Error(
          `Public channel '${cleaned}' cannot start with 'private-', 'presence-', or 'private-encrypted-'.`,
        );
      }
      return cleaned;

    case HostedayChannelType.PRIVATE:
      if (cleaned.startsWith("presence-") || cleaned.startsWith("private-encrypted-")) {
        throw new Error(
          `Private channel '${cleaned}' cannot use 'presence-' or 'private-encrypted-'.`,
        );
      }
      return cleaned.startsWith("private-") ? cleaned : `private-${cleaned}`;

    case HostedayChannelType.PRESENCE:
      if (cleaned.startsWith("private-") || cleaned.startsWith("private-encrypted-")) {
        throw new Error(
          `Presence channel '${cleaned}' cannot use 'private-' or 'private-encrypted-'.`,
        );
      }
      return cleaned.startsWith("presence-") ? cleaned : `presence-${cleaned}`;

    case HostedayChannelType.PRIVATE_ENCRYPTED:
      if (cleaned.startsWith("presence-")) {
        throw new Error(`Private encrypted channel '${cleaned}' cannot use 'presence-'.`);
      }
      if (cleaned.startsWith("private-encrypted-")) {
        return cleaned;
      }
      if (cleaned.startsWith("private-")) {
        return `private-encrypted-${cleaned.slice("private-".length)}`;
      }
      return `private-encrypted-${cleaned}`;
  }
}

export function inferChannelType(channelName: string): HostedayChannelType {
  const cleaned = channelName.trim();
  if (cleaned.startsWith("presence-")) {
    return HostedayChannelType.PRESENCE;
  }
  if (cleaned.startsWith("private-encrypted-")) {
    return HostedayChannelType.PRIVATE_ENCRYPTED;
  }
  if (cleaned.startsWith("private-")) {
    return HostedayChannelType.PRIVATE;
  }
  return HostedayChannelType.PUBLIC;
}
