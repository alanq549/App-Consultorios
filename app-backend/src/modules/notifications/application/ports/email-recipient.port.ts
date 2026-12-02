export interface NotificationEmailRecipientPort {
  findEmailAddress(userId: number): Promise<string | null>;
}
