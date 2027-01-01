export interface DueDealNotification {
  id: string;
  dealId: string;
  categoryId: string;
  dealTitle: string;
  locationName: string;
  isEarlyAccess: boolean;
  deliverAt: string;
}

export interface LocalDealNotificationContent {
  title: string;
  body: string;
  data: {
    dealId: string;
    notificationId: string;
  };
}
