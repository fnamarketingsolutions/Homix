import { forwardRef, useState } from "react";
import { useDispatch } from "react-redux";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { apiClient } from "../apiClient.js";
import { setAuthUser } from "../store.js";

const loginSchema = z.object({ email: z.email(), password: z.string().min(1) });
const emailSchema = z.object({ email: z.email() });
const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters")
  .max(128)
  .regex(/[a-z]/, "Include a lowercase letter")
  .regex(/[A-Z]/, "Include an uppercase letter")
  .regex(/\d/, "Include a number");
const resetSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

function AuthPanel({ title, description, children }) {
  return (
    <section className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">SECURE ADMINISTRATION</p>
        <h1>{title}</h1>
        <p className="auth-description">{description}</p>
        {children}
      </div>
    </section>
  );
}

const Field = forwardRef(function Field({ label, error, ...props }, ref) {
  return <label className="auth-field"><span>{label}</span><input {...props} ref={ref} />{error && <small className="field-error">{error}</small>}</label>;
});

function Feedback({ error, success }) {
  return (
    <>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {success && <p className="form-message form-success" role="status">{success}</p>}
    </>
  );
}

function SubmitButton({ loading, children }) {
  return <button className="button button-primary auth-submit" disabled={loading}>{loading ? "Please wait…" : children}</button>;
}

export function AdminLoginPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  const submit = async (values) => {
    setError("");
    try {
      const { data } = await apiClient.post("/auth/admin/login", values);
      dispatch(setAuthUser(data.data.user));
      navigate(location.state?.from ?? "/", { replace: true });
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not sign in.");
    }
  };
  return (
    <AuthPanel title="Admin sign in" description="This area is for authorised Homix administrators only.">
      <form className="auth-form" onSubmit={handleSubmit(submit)}>
        <Field label="Work email" type="email" autoComplete="username" error={errors.email?.message} {...register("email")} />
        <Field label="Password" type="password" autoComplete="current-password" error={errors.password?.message} {...register("password")} />
        <div className="auth-inline-link"><Link to="/forgot-password">Forgot password?</Link></div>
        <Feedback error={error} />
        <SubmitButton loading={isSubmitting}>Secure sign in</SubmitButton>
      </form>
    </AuthPanel>
  );
}

export function AdminForgotPasswordPage() {
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(emailSchema),
    defaultValues: { email: "" },
  });
  const submit = async (values) => {
    setError("");
    try {
      const { data } = await apiClient.post("/auth/forgot-password", values);
      setSuccess(data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not request a reset link.");
    }
  };
  return (
    <AuthPanel title="Reset admin password" description="We’ll send a secure reset link if an account matches that email.">
      <form className="auth-form" onSubmit={handleSubmit(submit)}>
        <Field label="Work email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        <Feedback error={error} success={success} />
        <SubmitButton loading={isSubmitting}>Send reset link</SubmitButton>
      </form>
      <p className="auth-switch"><Link to="/login">Back to sign in</Link></p>
    </AuthPanel>
  );
}

export function AdminResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });
  const submit = async ({ password }) => {
    setError("");
    setSuccess("");
    if (!token) {
      setError("This reset link is missing its token.");
      return;
    }
    try {
      const { data } = await apiClient.post("/auth/reset-password", { token, password });
      setSuccess(data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not reset your password.");
    }
  };
  return (
    <AuthPanel title="Set a secure password" description="Use a strong password that is unique to your Homix admin account.">
      <form className="auth-form" onSubmit={handleSubmit(submit)}>
        <Field label="New password" type="password" autoComplete="new-password" error={errors.password?.message} {...register("password")} />
        <Field label="Confirm password" type="password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register("confirmPassword")} />
        <Feedback error={error} success={success} />
        <SubmitButton loading={isSubmitting}>Set password</SubmitButton>
      </form>
      {success && <p className="auth-switch"><Link to="/login">Continue to admin sign in</Link></p>}
    </AuthPanel>
  );
}
