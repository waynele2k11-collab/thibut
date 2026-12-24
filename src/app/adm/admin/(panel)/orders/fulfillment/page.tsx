import Link from "next/link";
import { format } from "date-fns";
import { adminPath } from "@/lib/admin-path";
import { readAdminNotice } from "@/lib/custom-orders/runtime";
import { requireAdmin } from "@/utils/admin/auth";
import { ADMIN_BUTTON, ADMIN_FIELD, AdminNotice } from "@/components/admin/AdminNotice";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { loadFulfillmentQueueData } from "@/lib/fulfillment/fulfillmentService";
import {
  dispatchProductionJobAction,
  recordJobQcAction,
  saveMakerAction,
  updateJobTrackingAction,
} from "./actions";

const QUEUE_PATH = adminPath("/orders/fulfillment");
const INLINE_FIELD = `${ADMIN_FIELD} w-auto min-w-40`;

export default async function AdminFulfillmentQueuePage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { notice, error } = await searchParams;
  const data = await loadFulfillmentQueueData();
  const activeMakers = data.makers.filter((m) => m.active);
  const verifiedNotice = readAdminNotice("notice", QUEUE_PATH, notice) ?? undefined;
  const verifiedError = readAdminNotice("error", QUEUE_PATH, error) ?? undefined;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="mb-1">
            <Link
              href={adminPath("/orders")}
              className="inline-flex min-h-11 items-center font-body-md text-body-md text-on-surface-variant underline underline-offset-4 hover:text-secondary"
            >
              Back to Orders
            </Link>
          </p>
          <h1 className="font-headline-md text-headline-md text-on-background">
            Production &amp; Maker Dispatch Queue
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Route paid orders to local makers or POD partners. A new maker&apos;s first order always
            routes via Thi Bút for physical inspection.
          </p>
        </div>
      </div>

      <AdminNotice notice={verifiedNotice} error={verifiedError} />

      {!data.schemaReady ? (
        <Card className="p-6 space-y-2">
          <h2 className="font-headline-sm text-headline-sm text-on-background">
            Migration 0029 required
          </h2>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Apply additive migration <code>0029_production_jobs</code> to enable maker routing,
            production job packets, QC tracking, and split-shipment webhooks.
          </p>
        </Card>
      ) : (
        <>
          <Card className="p-6 space-y-4">
            <h2 className="font-headline-sm text-headline-sm text-on-background">
              Makers &amp; POD Partners
            </h2>
            <form action={saveMakerAction} className="grid gap-3 md:grid-cols-5 items-end">
              <div>
                <label
                  htmlFor="maker-code"
                  className="block font-label-caps text-label-caps uppercase text-on-surface-variant mb-1"
                >
                  Code
                </label>
                <input
                  id="maker-code"
                  name="code"
                  required
                  placeholder="local-austin-acrylic"
                  className={ADMIN_FIELD}
                />
              </div>
              <div>
                <label
                  htmlFor="maker-name"
                  className="block font-label-caps text-label-caps uppercase text-on-surface-variant mb-1"
                >
                  Name
                </label>
                <input
                  id="maker-name"
                  name="name"
                  required
                  placeholder="Austin Acrylic Workshop"
                  className={ADMIN_FIELD}
                />
              </div>
              <div>
                <label
                  htmlFor="maker-adapter"
                  className="block font-label-caps text-label-caps uppercase text-on-surface-variant mb-1"
                >
                  Adapter
                </label>
                <select id="maker-adapter" name="adapterKind" className={ADMIN_FIELD}>
                  <option value="LOCAL_SUBCONTRACT">Local Subcontract</option>
                  <option value="POD">POD Partner</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="maker-route"
                  className="block font-label-caps text-label-caps uppercase text-on-surface-variant mb-1"
                >
                  Default route
                </label>
                <select
                  id="maker-route"
                  name="defaultShippingRoute"
                  className={ADMIN_FIELD}
                >
                  <option value="VIA_THIBUT">Via Thi Bút (inspect &amp; ship)</option>
                  <option value="DIRECT_FROM_MAKER">Direct from maker</option>
                </select>
              </div>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface min-h-11">
                  <input type="checkbox" name="active" defaultChecked />
                  <span>Active</span>
                </label>
                <button type="submit" className={ADMIN_BUTTON}>
                  Save maker
                </button>
              </div>
            </form>

            {data.makers.length > 0 && (
              <div className="overflow-x-auto border-t border-outline-variant pt-4">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-outline-variant">
                      <th className="py-2 pr-4 font-label-caps text-label-caps uppercase text-on-surface-variant">
                        Maker
                      </th>
                      <th className="py-2 pr-4 font-label-caps text-label-caps uppercase text-on-surface-variant">
                        Adapter
                      </th>
                      <th className="py-2 pr-4 font-label-caps text-label-caps uppercase text-on-surface-variant">
                        Default Route
                      </th>
                      <th className="py-2 pr-4 font-label-caps text-label-caps uppercase text-on-surface-variant">
                        Completed Jobs
                      </th>
                      <th className="py-2 font-label-caps text-label-caps uppercase text-on-surface-variant">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant">
                    {data.makers.map((maker) => (
                      <tr key={maker.id}>
                        <td className="py-3 pr-4 font-body-md text-body-md text-on-background">
                          {maker.name}{" "}
                          <span className="text-on-surface-variant">({maker.code})</span>
                        </td>
                        <td className="py-3 pr-4 font-label-caps text-label-caps uppercase text-on-surface-variant">
                          {maker.adapterKind.replace(/_/g, " ")}
                        </td>
                        <td className="py-3 pr-4 font-body-md text-body-md text-on-surface-variant">
                          {maker.completedJobsCount < 1
                            ? "Via Thi Bút (1st order inspection required)"
                            : maker.defaultShippingRoute === "DIRECT_FROM_MAKER"
                              ? "Direct from maker"
                              : "Via Thi Bút"}
                        </td>
                        <td className="py-3 pr-4 font-body-md text-body-md text-on-background">
                          {maker.completedJobsCount}
                        </td>
                        <td className="py-3">
                          <Badge variant={maker.active ? "default" : "outline"}>
                            {maker.active ? "Active" : "Inactive"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="p-6 space-y-4">
            <h2 className="font-headline-sm text-headline-sm text-on-background">
              Paid Orders Ready for Dispatch ({data.orders.length})
            </h2>
            {activeMakers.length === 0 ? (
              <p className="font-body-md text-body-md text-on-surface-variant">
                Add at least one active maker above to dispatch production jobs.
              </p>
            ) : data.orders.length === 0 ? (
              <p className="font-body-md text-body-md text-on-surface-variant">
                No paid orders awaiting production right now.
              </p>
            ) : (
              <div className="space-y-4">
                {data.orders.map((order) => (
                  <div
                    key={order.orderId}
                    className="rounded border border-outline-variant bg-surface-container-low p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-body-lg text-body-lg text-on-background">
                        {order.orderNumber}
                      </span>
                      <Badge variant="outline">{order.fulfillmentStatus}</Badge>
                      {order.designRequestNumber && (
                        <Badge variant="seal">Custom {order.designRequestNumber}</Badge>
                      )}
                      <span className="font-body-md text-body-md text-on-surface-variant">
                        Active jobs: {order.activeJobsCount}
                      </span>
                    </div>

                    {order.isCustomOrder || order.items.length === 0 ? (
                      order.activeJobsCount > 0 ? (
                        <Badge variant="default">Dispatched</Badge>
                      ) : (
                        <form
                          action={dispatchProductionJobAction}
                          className="flex flex-wrap items-center gap-3"
                        >
                          <input type="hidden" name="orderId" value={order.orderId} />
                          <select
                            name="makerId"
                            aria-label={`Maker for ${order.orderNumber}`}
                            className={INLINE_FIELD}
                            required
                          >
                            {activeMakers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name} ({m.adapterKind === "POD" ? "POD" : "Local"})
                              </option>
                            ))}
                          </select>
                          <select
                            name="shippingRoute"
                            aria-label={`Shipping route for ${order.orderNumber}`}
                            className={INLINE_FIELD}
                          >
                            <option value="VIA_THIBUT">Via Thi Bút (inspect &amp; ship)</option>
                            <option value="DIRECT_FROM_MAKER">Direct from maker</option>
                          </select>
                          <button type="submit" className={ADMIN_BUTTON}>
                            Dispatch custom job
                          </button>
                        </form>
                      )
                    ) : (
                      <div className="space-y-2">
                        {order.items.map((item) => (
                          <form
                            key={item.orderItemId}
                            action={dispatchProductionJobAction}
                            className="flex flex-wrap items-center gap-3 border-t border-outline-variant pt-2"
                          >
                            <input type="hidden" name="orderId" value={order.orderId} />
                            <input type="hidden" name="orderItemId" value={item.orderItemId} />
                            <span className="font-body-md text-body-md text-on-background min-w-48">
                              {item.label}
                              {item.size ? ` (${item.size})` : ""} × {item.quantity}
                            </span>
                            {item.hasActiveJob ? (
                              <Badge variant="default">Dispatched</Badge>
                            ) : (
                              <>
                                <select
                                  name="makerId"
                                  aria-label={`Maker for ${item.label}`}
                                  className={INLINE_FIELD}
                                  required
                                >
                                  {activeMakers.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {m.name} ({m.adapterKind === "POD" ? "POD" : "Local"})
                                    </option>
                                  ))}
                                </select>
                                <select
                                  name="shippingRoute"
                                  aria-label={`Shipping route for ${item.label}`}
                                  className={INLINE_FIELD}
                                >
                                  <option value="VIA_THIBUT">Via Thi Bút</option>
                                  <option value="DIRECT_FROM_MAKER">Direct from maker</option>
                                </select>
                                <button type="submit" className={ADMIN_BUTTON}>
                                  Dispatch line
                                </button>
                              </>
                            )}
                          </form>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-6 space-y-4">
            <h2 className="font-headline-sm text-headline-sm text-on-background">
              Production Jobs ({data.jobs.length})
            </h2>
            {data.jobs.length === 0 ? (
              <p className="font-body-md text-body-md text-on-surface-variant">
                No production jobs dispatched yet.
              </p>
            ) : (
              <div className="space-y-4">
                {data.jobs.map((job) => (
                  <div
                    key={job.id}
                    className="rounded border border-outline-variant bg-surface-container-lowest p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-body-lg text-body-lg text-on-background">
                          {job.vendorReference ?? job.id.slice(0, 8)}
                        </span>
                        <Badge variant="outline">{job.status.replace(/_/g, " ")}</Badge>
                        <span className="font-body-md text-body-md text-on-surface-variant">
                          Order {job.orderNumber} · {job.makerName} (
                          {job.shippingRoute === "DIRECT_FROM_MAKER"
                            ? "Direct"
                            : "Via Thi Bút"}
                          )
                        </span>
                      </div>
                      <span className="font-label-caps text-label-caps text-on-surface-variant">
                        {format(new Date(job.createdAt), "MMM d, yyyy HH:mm")}
                      </span>
                    </div>

                    {job.approvedFileSha256 && (
                      <p className="font-body-md text-body-md text-on-surface-variant">
                        Approved proof SHA-256: <code>{job.approvedFileSha256.slice(0, 16)}…</code>
                      </p>
                    )}

                    {job.qcNotes && (
                      <p className="font-body-md text-body-md text-on-surface-variant">
                        QC notes: {job.qcNotes}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-4 border-t border-outline-variant pt-3">
                      {!["SHIPPED", "DELIVERED", "CANCELLED", "QC_FAILED"].includes(job.status) && (
                        <form action={recordJobQcAction} className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="jobId" value={job.id} />
                          <select
                            name="outcome"
                            aria-label={`QC outcome for ${job.vendorReference ?? job.id}`}
                            className={INLINE_FIELD}
                          >
                            <option value="QC_PASSED">QC Passed</option>
                            <option value="QC_FAILED">QC Failed (Reprint)</option>
                          </select>
                          <input
                            name="qcNotes"
                            aria-label={`QC notes for ${job.vendorReference ?? job.id}`}
                            placeholder="QC notes"
                            maxLength={500}
                            className={INLINE_FIELD}
                          />
                          <button type="submit" className={ADMIN_BUTTON}>
                            Save QC
                          </button>
                        </form>
                      )}

                      {!["DELIVERED", "CANCELLED", "QC_FAILED"].includes(job.status) && (
                        <form
                          action={updateJobTrackingAction}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <input type="hidden" name="jobId" value={job.id} />
                          <select
                            name="nextStatus"
                            aria-label={`Shipment status for ${job.vendorReference ?? job.id}`}
                            defaultValue={job.status === "SHIPPED" ? "DELIVERED" : "SHIPPED"}
                            className={INLINE_FIELD}
                          >
                            <option value="MANUFACTURING">Manufacturing</option>
                            <option value="SHIPPED">Shipped</option>
                            <option value="DELIVERED">Delivered</option>
                            <option value="EXCEPTION">Exception</option>
                            <option value="CANCELLED">Cancelled</option>
                          </select>
                          <input
                            name="trackingCarrier"
                            aria-label={`Carrier for ${job.vendorReference ?? job.id}`}
                            placeholder="Carrier"
                            defaultValue={job.trackingCarrier ?? ""}
                            maxLength={40}
                            className={INLINE_FIELD}
                          />
                          <input
                            name="trackingNumber"
                            aria-label={`Tracking number for ${job.vendorReference ?? job.id}`}
                            placeholder="Tracking number"
                            defaultValue={job.trackingNumber ?? ""}
                            maxLength={64}
                            className={INLINE_FIELD}
                          />
                          <button type="submit" className={ADMIN_BUTTON}>
                            Update shipment
                          </button>
                        </form>
                      )}

                      {job.status === "QC_FAILED" && !job.hasActiveReplacement && activeMakers.length > 0 && (
                        <form
                          action={dispatchProductionJobAction}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <input type="hidden" name="orderId" value={job.orderId} />
                          {job.orderItemId && (
                            <input type="hidden" name="orderItemId" value={job.orderItemId} />
                          )}
                          <input type="hidden" name="reprintOfJobId" value={job.id} />
                          <select
                            name="makerId"
                            aria-label={`Reprint maker for ${job.orderNumber}`}
                            defaultValue={job.makerId}
                            className={INLINE_FIELD}
                            required
                          >
                            {activeMakers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name} ({m.adapterKind === "POD" ? "POD" : "Local"})
                              </option>
                            ))}
                          </select>
                          <input type="hidden" name="shippingRoute" value="VIA_THIBUT" />
                          <button type="submit" className={ADMIN_BUTTON}>
                            Dispatch reprint (via Thi Bút)
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
