import "server-only";
import { createApiClient } from "@invoiceagent/shared";

// Server-side reads from the backend (NEXT_PUBLIC_BACKEND_URL), which indexes the Base contracts.
const real = createApiClient({ baseUrl: process.env.NEXT_PUBLIC_BACKEND_URL });

export const api = {
  listInvoices: real.listInvoices,
  getInvoice: real.getInvoice,
  listAudit: real.listAudit,
  getApproval: real.getApproval,
  getInvoiceApproval: real.getInvoiceApproval,
  getScoreMock: real.getScoreMock,
};
