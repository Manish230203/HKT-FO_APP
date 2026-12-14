import { useState, useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppLayout } from "@/components/layout/AppLayout";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle } from "lucide-react";

import NightVisitReportsList from "./pages/night-visit/NightVisitReportsList";
import CreateNightVisitReport from "./pages/night-visit/CreateNightVisitReport";
import ObservationDetails from "./pages/night-visit/ObservationDetails";
import NightVisitReportPreview from "./pages/night-visit/NightVisitReportPreview";
import NightVisitTemplateBuilder from "./pages/night-visit/NightVisitTemplateBuilder";

import DayVisitReportsList from "./pages/day-visit/DayVisitReportsList";
import CreateDayVisitReport from "./pages/day-visit/CreateDayVisitReport";
import DayVisitReportPreview from "./pages/day-visit/DayVisitReportPreview";
import DayVisitTemplateBuilder from "./pages/day-visit/DayVisitTemplateBuilder";
import Dashboard from "./pages/Dashboard";
import GeneralVisit from "./pages/general-visit/GeneralVisit";
import GeneralVisitPreview from "./pages/general-visit/GeneralVisitPreview";
import MySites from "./pages/MySites";
import SiteChecklists from "./pages/SiteChecklists";

import GuardAttendance from "./pages/attendance/GuardAttendance";
import GuardRequests from "./pages/attendance/GuardRequests";
import RegularizationHistory from "./pages/attendance/RegularizationHistory";

import Login from "./pages/Login";
import api from "./services/api";
import SelectVisitType from "./pages/SelectVisitType";

import LiveGPSTracking from "./pages/LiveGPSTracking";
import TrackHistory from "./pages/TrackHistory";
import PlannedVsActualVisits from "./pages/PlannedVsActualVisits";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: false,
    },
  },
});

const clearStoredAuth = () => {
  sessionStorage.removeItem("access_token");
  sessionStorage.removeItem("user");
};

const validateSession = async () => {
  const token = sessionStorage.getItem("access_token");
  if (!token) {
    return false;
  }

  try {
    await api.get("/auth/me");
    return true;
  } catch {
    clearStoredAuth();
    return false;
  }
};

const AuthCheckLoader = () => (
  <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground bg-slate-950 text-slate-400 dark:text-slate-500">
    Checking session...
  </div>
);

const ProtectedRoute = ({ children }) => {
  const [isChecking, setIsChecking] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const runCheck = async () => {
      const valid = await validateSession();
      if (isMounted) {
        setIsAuthenticated(valid);
        setIsChecking(false);
      }
    };

    runCheck();

    return () => {
      isMounted = false;
    };
  }, []);

  if (isChecking) {
    return <AuthCheckLoader />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

const LoginRoute = ({ children }) => {
  const [isChecking, setIsChecking] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const runCheck = async () => {
      const valid = await validateSession();
      if (isMounted) {
        setIsAuthenticated(valid);
        setIsChecking(false);
      }
    };

    runCheck();

    return () => {
      isMounted = false;
    };
  }, []);

  if (isChecking) {
    return <AuthCheckLoader />;
  }

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
};

const AdminRoute = ({ children }) => {
  const userRaw = sessionStorage.getItem("user");
  let isAdmin = false;
  if (userRaw) {
    try {
      const user = JSON.parse(userRaw);
      isAdmin = user?.role?.toLowerCase() === "admin" || user?.role?.toLowerCase() === "it admin";
    } catch (e) {
      isAdmin = false;
    }
  }

  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
};

const App = () => {
  const [alertState, setAlertState] = useState({ isOpen: false, title: "Alert", message: "" });

  useEffect(() => {
    window.alert = (message) => {
      let title = "Selection Required";
      if (
        message.toLowerCase().includes("compulsory") ||
        message.toLowerCase().includes("mandatory") ||
        message.toLowerCase().includes("select")
      ) {
        title = "Selection Required";
      } else if (message.toLowerCase().includes("fail") || message.toLowerCase().includes("error")) {
        title = "Error";
      } else if (message.toLowerCase().includes("success")) {
        title = "Success";
      } else {
        title = "Alert";
      }

      setAlertState({
        isOpen: true,
        title,
        message,
      });
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Routes>
            <Route
              path="/login"
              element={
                <LoginRoute>
                  <Login />
                </LoginRoute>
              }
            />

            <Route
              path="/*"
              element={
                <ProtectedRoute>
                  <AppLayout>
                    <Routes>
                      {/* Dashboard Route */}
                      <Route
                        path="/"
                        element={<Dashboard />}
                      />
                      <Route
                        path="/dashboard"
                        element={<Dashboard />}
                      />
                      <Route
                        path="/my-sites"
                        element={<MySites />}
                      />
                      <Route
                        path="/site-checklists"
                        element={<SiteChecklists />}
                      />
                      <Route
                        path="/select-visit-type"
                        element={<SelectVisitType />}
                      />

                      {/* GPS & Site Visit Tracking Routes */}
                      <Route
                        path="/gps/live"
                        element={<LiveGPSTracking />}
                      />
                      <Route
                        path="/gps/history"
                        element={<TrackHistory />}
                      />
                      <Route
                        path="/gps/planned-vs-actual"
                        element={<PlannedVsActualVisits />}
                      />

                      {/* Officer Night Round Routes */}
                      <Route
                        path="/officer-rounds"
                        element={<NightVisitReportsList />}
                      />
                      <Route
                        path="/officer-rounds/create"
                        element={<CreateNightVisitReport />}
                      />
                      <Route
                        path="/officer-rounds/observation/:id"
                        element={<ObservationDetails />}
                      />
                      <Route
                        path="/officer-rounds/preview/:id"
                        element={<NightVisitReportPreview />}
                      />
                      <Route
                        path="/officer-rounds/template-builder"
                        element={
                          <AdminRoute>
                            <NightVisitTemplateBuilder />
                          </AdminRoute>
                        }
                      />

                      {/* Officer Day Visit Routes */}
                      <Route
                        path="/officer-visits"
                        element={<DayVisitReportsList />}
                      />
                      <Route
                        path="/officer-visits/reports"
                        element={<DayVisitReportsList />}
                      />
                      <Route
                        path="/officer-visit/reports"
                        element={<DayVisitReportsList />}
                      />
                      <Route
                        path="/officer-visit"
                        element={<Navigate to="/officer-visits" replace />}
                      />
                      <Route
                        path="/general-visits"
                        element={<GeneralVisit />}
                      />
                      <Route
                        path="/general-visits/preview/:id"
                        element={<GeneralVisitPreview />}
                      />

                      {/* Attendance Routes */}
                      <Route
                        path="/attendance/guard-attendance"
                        element={<GuardAttendance />}
                      />
                      <Route
                        path="/attendance/guard-requests"
                        element={<GuardRequests />}
                      />
                      <Route
                        path="/attendance/regularize-history"
                        element={<RegularizationHistory />}
                      />
                      <Route
                        path="/officer-visits/create"
                        element={<CreateDayVisitReport />}
                      />
                      <Route
                        path="/officer-visit/create"
                        element={<CreateDayVisitReport />}
                      />
                      <Route
                        path="/officer-visits/edit/:id"
                        element={<CreateDayVisitReport />}
                      />
                      <Route
                        path="/officer-visit/edit/:id"
                        element={<CreateDayVisitReport />}
                      />
                      <Route
                        path="/officer-visits/preview/:id"
                        element={<DayVisitReportPreview />}
                      />
                      <Route
                        path="/officer-visit/preview/:id"
                        element={<DayVisitReportPreview />}
                      />
                      <Route
                        path="/officer-visits/template-builder"
                        element={
                          <AdminRoute>
                            <DayVisitTemplateBuilder />
                          </AdminRoute>
                        }
                      />
                      <Route
                        path="/officer-visit/template-builder"
                        element={
                          <AdminRoute>
                            <DayVisitTemplateBuilder />
                          </AdminRoute>
                        }
                      />

                      {/* Fallback */}
                      <Route
                        path="*"
                        element={<Navigate to="/officer-rounds" replace />}
                      />
                    </Routes>
                  </AppLayout>
                </ProtectedRoute>
              }
            />
          </Routes>
        </BrowserRouter>
      
      {/* Universal custom alert modal matching request design */}
      <Dialog open={alertState.isOpen} onOpenChange={(open) => setAlertState(prev => ({ ...prev, isOpen: open }))}>
        <DialogContent className="max-w-[340px] rounded-2xl border border-border bg-card p-6 shadow-2xl flex flex-col items-center text-center text-xs">
          {/* Warning Icon Container */}
          <div className="h-16 w-16 rounded-full bg-amber-500/10 flex items-center justify-center text-amber-500 mb-4">
            <AlertTriangle className="h-8 w-8" />
          </div>
          
          <h2 className="text-base font-bold text-foreground mb-2 tracking-tight">
            {alertState.title}
          </h2>
          
          <p className="text-muted-foreground text-xs mb-6 max-w-[240px] leading-relaxed">
            {alertState.message}
          </p>
          
          <Button
            onClick={() => setAlertState(prev => ({ ...prev, isOpen: false }))}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs h-10.5 rounded-xl transition-all shadow-md"
          >
            OK
          </Button>
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  </QueryClientProvider>
  );
};

export default App;