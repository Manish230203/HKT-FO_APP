import React, { useEffect, useState } from "react";
import api from "@/services/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { CheckCircle2, XCircle, RefreshCw, UserCheck, MapPin, Phone, User } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

export default function GuardRequests() {
  const { toast } = useToast();
  const [requests, setRequests] = useState([]);
  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState(null);
  const [rejectModal, setRejectModal] = useState({ open: false, req: null, remarks: "" });

  const fetchRequests = async (status = statusFilter) => {
    try {
      setLoading(true);
      const res = await api.get("/admin/guard-requests", {
        params: { admin_status: status },
      });
      setRequests(res.data?.requests || []);
    } catch (err) {
      toast({
        title: "Failed to load requests",
        description: err?.response?.data?.message || "Could not fetch guard requests.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests(statusFilter);
  }, [statusFilter]);

  const handleApprove = async (req) => {
    try {
      setProcessingId(req.oid);
      const res = await api.post(`/admin/guard-requests/${req.oid}/approve`);
      toast({
        title: "Guard Approved",
        description: res.data?.message || `${req.name} approved and onboarded.`,
      });
      await fetchRequests(statusFilter);
    } catch (err) {
      toast({
        title: "Approval Failed",
        description: err?.response?.data?.message || "Could not approve guard request.",
        variant: "destructive",
      });
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectConfirm = async () => {
    const target = rejectModal.req;
    if (!target) return;
    try {
      setProcessingId(target.oid);
      await api.post(`/admin/guard-requests/${target.oid}/reject`, {
        remarks: rejectModal.remarks.trim() || undefined,
      });
      toast({
        title: "Request Rejected",
        description: `${target.name}'s request has been rejected.`,
      });
      setRejectModal({ open: false, req: null, remarks: "" });
      await fetchRequests(statusFilter);
    } catch (err) {
      toast({
        title: "Rejection Failed",
        description: err?.response?.data?.message || "Could not reject guard request.",
        variant: "destructive",
      });
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">New Guard Requests</h1>
          <p className="text-sm text-muted-foreground">
            Field Officer-assigned NEW_USER registrations awaiting Admin approval
          </p>
        </div>

        <div className="flex items-center gap-2">
          {["PENDING", "APPROVED", "REJECTED", "ALL"].map((tab) => (
            <Button
              key={tab}
              size="sm"
              variant={statusFilter === tab ? "default" : "outline"}
              onClick={() => setStatusFilter(tab)}
            >
              {tab}
            </Button>
          ))}
          <Button size="sm" variant="outline" onClick={() => fetchRequests(statusFilter)} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {loading ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            Loading guard requests...
          </CardContent>
        </Card>
      ) : requests.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            No guard requests found for status: {statusFilter}.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {requests.map((req) => (
            <Card key={req.oid} className="overflow-hidden">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {req.id_photo_url ? (
                      <img
                        src={req.id_photo_url}
                        alt={req.name}
                        className="h-12 w-12 rounded-full border object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                        <User className="h-6 w-6 text-muted-foreground" />
                      </div>
                    )}
                    <div>
                      <CardTitle className="text-base">{req.name}</CardTitle>
                      <p className="text-xs text-muted-foreground">
                        {req.emp_code || "No Code"} • {req.designation || "Guard"}
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant={
                      req.Admin_status === "APPROVED"
                        ? "default"
                        : req.Admin_status === "REJECTED"
                        ? "destructive"
                        : "secondary"
                    }
                  >
                    {req.Admin_status}
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 text-sm">
                <div className="space-y-1.5 rounded-lg bg-muted/50 p-3">
                  <div className="flex items-center gap-2">
                    <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>{req.new_mobile}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5 text-blue-500" />
                    <span className="font-medium">Assigned Site: {req.site || "—"}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <UserCheck className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Assigned by: {req.field_officer_name || "Field Officer"}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Requested: {req.created_at ? new Date(req.created_at).toLocaleString() : "—"}
                  </div>
                </div>

                {req.Admin_status === "PENDING" && (
                  <div className="flex gap-2 pt-1">
                    <Button
                      className="flex-1 bg-emerald-600 hover:bg-emerald-700"
                      size="sm"
                      disabled={processingId === req.oid}
                      onClick={() => handleApprove(req)}
                    >
                      <CheckCircle2 className="mr-1.5 h-4 w-4" />
                      Approve
                    </Button>
                    <Button
                      className="flex-1"
                      variant="destructive"
                      size="sm"
                      disabled={processingId === req.oid}
                      onClick={() => setRejectModal({ open: true, req, remarks: "" })}
                    >
                      <XCircle className="mr-1.5 h-4 w-4" />
                      Reject
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={rejectModal.open}
        onOpenChange={(open) => !open && setRejectModal({ open: false, req: null, remarks: "" })}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject Guard Request</DialogTitle>
            <DialogDescription>
              Are you sure you want to reject {rejectModal.req?.name}? Field Officer status will remain unchanged.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            placeholder="Optional rejection remarks..."
            value={rejectModal.remarks}
            onChange={(e) => setRejectModal((prev) => ({ ...prev, remarks: e.target.value }))}
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRejectModal({ open: false, req: null, remarks: "" })}
            >
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleRejectConfirm} disabled={processingId !== null}>
              Confirm Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
