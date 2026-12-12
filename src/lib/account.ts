// Types for the My Account page. Kept in their own file so shared files stay untouched.
export type AccountData = {
  name: string | null;
  phone: string;
  memberSince: string;
  whatsappOptIn: boolean;
  marketingOptIn: boolean;
  goldHistory: {
    at: string;
    merchantName: string;
    receiptNo: string;
    drawAt: string | null;
    inDraw: boolean;
  }[];
};
