import "./global.css";

import { Toaster } from "@/components/ui/toaster";
import { createRoot } from "react-dom/client";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Routes, Route, useLocation, useNavigate } from "react-router-dom";
import { useEffect } from "react";
import Index from "./pages/Index";
import Dashboard from "./pages/Dashboard";
import AdminDashboard from "./pages/AdminDashboard";
import Auth from "./pages/Auth";
import AuthCallback from "./pages/AuthCallback";
import ResetPassword from "./pages/ResetPassword";
import { inRecovery, markRecovery, takeRecoveryLink } from "@/lib/password-recovery";
import Onboarding from "./pages/Onboarding";
import InstructorWorkspace from "./pages/InstructorWorkspace";
import NotFound from "./pages/NotFound";
import ProtectedRoute from "@/components/ProtectedRoute";
import { AuthProvider, useAuth } from "@/lib/auth";
import { usePresence } from "@/lib/presence";
import ProfileViewerHost from "@/components/profile/ProfileViewerHost";

const queryClient = new QueryClient();

/** Keeps "Active now" and last_seen_at accurate for the signed-in user. */
function PresenceRunner() {
  const { user, profile } = useAuth();
  usePresence(profile ? user?.id : null);
  return null;
}

/**
 * Someone who opened a password reset email is signed in by the link. Until
 * they choose a new password (or skip it), every page sends them to
 * /reset-password, even if the link landed on the home page.
 */
function RecoveryGate() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!user || pathname === "/reset-password" || pathname === "/auth/callback") return;
    if (inRecovery() || takeRecoveryLink()) {
      markRecovery();
      navigate("/reset-password", { replace: true });
    }
  }, [user, pathname, navigate]);
  return null;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <AuthProvider>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ProfileViewerHost />
          <PresenceRunner />
          <RecoveryGate />
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/login" element={<Auth />} />
            <Route path="/register" element={<Auth />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/onboarding" element={<Onboarding />} />
            <Route path="/instructor" element={<ProtectedRoute allow="instructor"><Navigate to="/instructor/attendance" replace /></ProtectedRoute>} />
            <Route path="/instructor/attendance" element={<ProtectedRoute allow="instructor"><InstructorWorkspace /></ProtectedRoute>} />
            <Route path="/instructor/loads" element={<ProtectedRoute allow="instructor"><InstructorWorkspace /></ProtectedRoute>} />
            <Route path="/instructor/alerts" element={<Navigate to="/instructor/attendance" replace />} />
            <Route path="/instructor/history" element={<ProtectedRoute allow="instructor"><InstructorWorkspace /></ProtectedRoute>} />
            <Route path="/instructor/people" element={<ProtectedRoute allow="instructor"><InstructorWorkspace /></ProtectedRoute>} />
            <Route path="/instructor/evaluation" element={<ProtectedRoute allow="instructor"><InstructorWorkspace /></ProtectedRoute>} />
            <Route path="/instructor/profile" element={<ProtectedRoute allow="instructor"><InstructorWorkspace /></ProtectedRoute>} />
            <Route path="/instructor/settings" element={<ProtectedRoute allow="instructor"><InstructorWorkspace /></ProtectedRoute>} />
            <Route path="/dashboard" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/admin" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/attendance" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/students" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/courses" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/calendar" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/records" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/monitoring" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/attendance-monitoring" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/accuracy" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/reports" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/analytics" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/risk" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/research" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/audit" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/early-warning" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/departments" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/users" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/settings" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/people" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/admin/profile" element={<ProtectedRoute allow="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </TooltipProvider>
  </QueryClientProvider>
);

createRoot(document.getElementById("root")!).render(<App />);
