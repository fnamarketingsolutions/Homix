import { forwardRef, useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { apiClient } from "../apiClient.js";
import { setAuthUser } from "../store.js";
import NotificationPreferences from "../components/NotificationPreferences.jsx";

const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters")
  .max(128)
  .regex(/[a-z]/, "Include a lowercase letter")
  .regex(/[A-Z]/, "Include an uppercase letter")
  .regex(/\d/, "Include a number");
const loginSchema = z.object({ email: z.email(), password: z.string().min(1) });
const registrationSchema = z
  .object({
    fullName: z.string().trim().min(2, "Enter your name").max(120),
    email: z.email(),
    phone: z.union([z.literal(""), z.string().regex(/^\+[1-9]\d{7,14}$/, "Use international format, e.g. +447700900123")]),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });
const emailSchema = z.object({ email: z.email() });
const resetSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

function AuthPanel({ eyebrow = "CUSTOMER ACCOUNT", title, description, children }) {
  return (
    <section className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="auth-description">{description}</p>
        {children}
      </div>
    </section>
  );
}

const Field = forwardRef(function Field({ label, error, ...props }, ref) {
  return (
    <label className="auth-field">
      <span>{label}</span>
      <input {...props} ref={ref} />
      {error && <small className="field-error">{error}</small>}
    </label>
  );
});

function FormError({ children }) {
  return children ? <p className="form-message form-error" role="alert">{children}</p> : null;
}

function SubmitButton({ loading, children }) {
  return <button className="button button-primary auth-submit" disabled={loading}>{loading ? "Please wait…" : children}</button>;
}

export function CustomerLoginPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const submit = async (values) => {
    setServerError("");
    try {
      const { data } = await apiClient.post("/auth/login", values);
      dispatch(setAuthUser(data.data.user));
      navigate(location.state?.from ?? "/profile", { replace: true });
    } catch (error) {
      setServerError(error.response?.data?.message ?? "Could not sign in. Please try again.");
    }
  };

  return (
    <AuthPanel title="Welcome back" description="Sign in to manage your home services.">
      <form className="auth-form" onSubmit={handleSubmit(submit)}>
        <Field label="Email address" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        <Field label="Password" type="password" autoComplete="current-password" error={errors.password?.message} {...register("password")} />
        <div className="auth-inline-link"><Link to="/forgot-password">Forgot password?</Link></div>
        <FormError>{serverError}</FormError>
        <SubmitButton loading={isSubmitting}>Sign in</SubmitButton>
      </form>
      <p className="auth-switch">New to Homix? <Link to="/register">Create an account</Link></p>
    </AuthPanel>
  );
}

export function CustomerRegisterPage() {
  const [message, setMessage] = useState("");
  const [serverError, setServerError] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(registrationSchema),
    defaultValues: { fullName: "", email: "", phone: "", password: "", confirmPassword: "" },
  });

  const submit = async ({ confirmPassword, ...values }) => {
    setMessage("");
    setServerError("");
    try {
      await apiClient.post("/auth/register/customer", {
        ...values,
        ...(values.phone ? { phone: values.phone } : { phone: undefined }),
      });
      setMessage("Account created. Check your email for the verification link before signing in.");
    } catch (error) {
      setServerError(error.response?.data?.message ?? "Could not create your account. Please try again.");
    }
  };

  return (
    <AuthPanel title="Create your account" description="A few details and you’re ready to book trusted local help.">
      <form className="auth-form" onSubmit={handleSubmit(submit)}>
        <Field label="Full name" autoComplete="name" error={errors.fullName?.message} {...register("fullName")} />
        <Field label="Email address" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        <Field label="Phone (optional)" type="tel" placeholder="+447700900123" autoComplete="tel" error={errors.phone?.message} {...register("phone")} />
        <Field label="Password" type="password" autoComplete="new-password" error={errors.password?.message} {...register("password")} />
        <Field label="Confirm password" type="password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register("confirmPassword")} />
        <FormError>{serverError}</FormError>
        {message && <p className="form-message form-success" role="status">{message}</p>}
        <SubmitButton loading={isSubmitting}>Create account</SubmitButton>
      </form>
      <p className="auth-switch">Already registered? <Link to="/login">Sign in</Link></p>
    </AuthPanel>
  );
}

export function ForgotPasswordPage() {
  const [message, setMessage] = useState("");
  const [serverError, setServerError] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(emailSchema),
    defaultValues: { email: "" },
  });

  const submit = async (values) => {
    setMessage("");
    setServerError("");
    try {
      const { data } = await apiClient.post("/auth/forgot-password", values);
      setMessage(data.message);
    } catch (error) {
      setServerError(error.response?.data?.message ?? "Could not request a reset link.");
    }
  };

  return (
    <AuthPanel title="Reset your password" description="We’ll send a secure reset link if an account matches that email.">
      <form className="auth-form" onSubmit={handleSubmit(submit)}>
        <Field label="Email address" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        <FormError>{serverError}</FormError>
        {message && <p className="form-message form-success" role="status">{message}</p>}
        <SubmitButton loading={isSubmitting}>Send reset link</SubmitButton>
      </form>
      <p className="auth-switch"><Link to="/login">Back to sign in</Link></p>
    </AuthPanel>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const [state, setState] = useState({ loading: true, message: "", error: "" });

  useEffect(() => {
    let active = true;
    if (!token) {
      setState({ loading: false, message: "", error: "This verification link is missing its token." });
      return () => { active = false; };
    }
    apiClient
      .post("/auth/verify-email", { token })
      .then(({ data }) => {
        if (active) setState({ loading: false, message: data.message, error: "" });
      })
      .catch((error) => {
        if (active) {
          setState({
            loading: false,
            message: "",
            error: error.response?.data?.message ?? "Could not verify this email address.",
          });
        }
      });
    return () => { active = false; };
  }, [token]);

  return (
    <AuthPanel title="Verify your email" description="Confirm your email address to activate your customer account.">
      {state.loading && <p className="form-message">Verifying your link…</p>}
      {state.message && <p className="form-message form-success" role="status">{state.message}</p>}
      <FormError>{state.error}</FormError>
      <Link className="button button-primary auth-submit" to="/login">Continue to sign in</Link>
    </AuthPanel>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const [message, setMessage] = useState("");
  const [serverError, setServerError] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });

  const submit = async ({ password }) => {
    setMessage("");
    setServerError("");
    if (!token) {
      setServerError("This reset link is missing its token.");
      return;
    }
    try {
      const { data } = await apiClient.post("/auth/reset-password", { token, password });
      setMessage(data.message);
    } catch (error) {
      setServerError(error.response?.data?.message ?? "Could not reset your password.");
    }
  };

  return (
    <AuthPanel title="Choose a new password" description="Use a strong password you have not used here before.">
      <form className="auth-form" onSubmit={handleSubmit(submit)}>
        <Field label="New password" type="password" autoComplete="new-password" error={errors.password?.message} {...register("password")} />
        <Field label="Confirm password" type="password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register("confirmPassword")} />
        <FormError>{serverError}</FormError>
        {message && <p className="form-message form-success" role="status">{message}</p>}
        <SubmitButton loading={isSubmitting}>Update password</SubmitButton>
      </form>
      {message && <p className="auth-switch"><Link to="/login">Go to sign in</Link></p>}
    </AuthPanel>
  );
}

const customerProfileSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().max(80),
  phone: z.union([z.literal(""), z.string().regex(/^\+[1-9]\d{7,14}$/, "Use international format")]),
});
const savedAddressSchema = z.object({
  label: z.string().trim().min(1).max(40),
  addressLine1: z.string().trim().min(1).max(120),
  addressLine2: z.string().trim().max(120),
  town: z.string().trim().min(1).max(80),
  postcode: z.string().trim().min(5).max(10),
  isDefault: z.boolean(),
});

export function CustomerProfilePage() {
  const [profile, setProfile] = useState(null);
  const [pageError, setPageError] = useState("");
  const [profileMessage, setProfileMessage] = useState("");
  const [addressMessage, setAddressMessage] = useState("");
  const profileForm = useForm({
    resolver: zodResolver(customerProfileSchema),
    defaultValues: { firstName: "", lastName: "", phone: "" },
  });
  const addressForm = useForm({
    resolver: zodResolver(savedAddressSchema),
    defaultValues: { label: "Home", addressLine1: "", addressLine2: "", town: "", postcode: "", isDefault: false },
  });

  const loadProfile = async () => {
    setPageError("");
    try {
      const { data } = await apiClient.get("/customers/me");
      setProfile(data.data);
      profileForm.reset({
        firstName: data.data.profile?.firstName ?? "",
        lastName: data.data.profile?.lastName ?? "",
        phone: data.data.user.phone ?? "",
      });
    } catch (error) {
      setPageError(error.response?.data?.message ?? "Could not load your profile.");
    }
  };

  useEffect(() => { void loadProfile(); }, []);

  const saveProfile = async (values) => {
    setProfileMessage("");
    setPageError("");
    try {
      const { data } = await apiClient.patch("/customers/me", {
        firstName: values.firstName,
        ...(values.lastName ? { lastName: values.lastName } : {}),
        phone: values.phone || null,
      });
      setProfile(data.data);
      setProfileMessage("Your profile has been updated.");
    } catch (error) {
      setPageError(error.response?.data?.message ?? "Could not update your profile.");
    }
  };

  const addAddress = async (values) => {
    setAddressMessage("");
    setPageError("");
    try {
      await apiClient.post("/customers/me/addresses", values);
      addressForm.reset({ label: "Home", addressLine1: "", addressLine2: "", town: "", postcode: "", isDefault: false });
      setAddressMessage("Address saved.");
      await loadProfile();
    } catch (error) {
      setPageError(error.response?.data?.message ?? "Could not save this address.");
    }
  };

  const updateAddress = async (addressId, action) => {
    setPageError("");
    try {
      if (action === "default") {
        await apiClient.patch(`/customers/me/addresses/${addressId}/default`);
      } else {
        await apiClient.delete(`/customers/me/addresses/${addressId}`);
      }
      await loadProfile();
    } catch (error) {
      setPageError(error.response?.data?.message ?? "Could not update this address.");
    }
  };

  return (
    <section className="section profile-page">
      <div className="profile-heading"><p className="eyebrow">YOUR HOMIX ACCOUNT</p><h1 className="section-title">Your profile</h1><p className="muted">Manage your details and the addresses you use for bookings.</p></div>
      {pageError && <p className="form-message form-error" role="alert">{pageError}</p>}
      {!profile && !pageError && <p className="muted">Loading your profile…</p>}
      {profile && (
        <div className="profile-grid">
          <section className="profile-panel">
            <h2>Personal details</h2>
            <p className="profile-email">{profile.user.email} <span>{profile.user.emailVerified ? "Verified" : "Unverified"}</span></p>
            <form className="auth-form" onSubmit={profileForm.handleSubmit(saveProfile)}>
              <Field label="First name" autoComplete="given-name" error={profileForm.formState.errors.firstName?.message} {...profileForm.register("firstName")} />
              <Field label="Last name" autoComplete="family-name" error={profileForm.formState.errors.lastName?.message} {...profileForm.register("lastName")} />
              <Field label="Phone" type="tel" placeholder="+447700900123" autoComplete="tel" error={profileForm.formState.errors.phone?.message} {...profileForm.register("phone")} />
              {profileMessage && <p className="form-message form-success">{profileMessage}</p>}
              <SubmitButton loading={profileForm.formState.isSubmitting}>Save details</SubmitButton>
            </form>
          </section>
          <section className="profile-panel">
            <h2>Saved addresses</h2>
            <div className="address-list">
              {profile.addresses.map((address) => (
                <article className="address-card" key={address._id}>
                  <div><strong>{address.label}</strong>{address.isDefault && <span className="default-badge">Default</span>}<p>{address.addressLine1}{address.addressLine2 ? `, ${address.addressLine2}` : ""}<br />{address.town}, {address.postcode}</p></div>
                  <div className="address-actions">
                    {!address.isDefault && <button className="text-button" onClick={() => updateAddress(address._id, "default")}>Make default</button>}
                    <button className="text-button danger-text" onClick={() => updateAddress(address._id, "delete")}>Remove</button>
                  </div>
                </article>
              ))}
              {profile.addresses.length === 0 && <p className="muted">You haven’t saved an address yet.</p>}
            </div>
            <h3 className="form-subtitle">Add an address</h3>
            <form className="auth-form" onSubmit={addressForm.handleSubmit(addAddress)}>
              <Field label="Label" placeholder="Home, work…" error={addressForm.formState.errors.label?.message} {...addressForm.register("label")} />
              <Field label="Address line 1" autoComplete="address-line1" error={addressForm.formState.errors.addressLine1?.message} {...addressForm.register("addressLine1")} />
              <Field label="Address line 2 (optional)" autoComplete="address-line2" error={addressForm.formState.errors.addressLine2?.message} {...addressForm.register("addressLine2")} />
              <div className="form-row">
                <Field label="Town / city" autoComplete="address-level2" error={addressForm.formState.errors.town?.message} {...addressForm.register("town")} />
                <Field label="Postcode" autoComplete="postal-code" error={addressForm.formState.errors.postcode?.message} {...addressForm.register("postcode")} />
              </div>
              <label className="checkbox-field"><input type="checkbox" {...addressForm.register("isDefault")} /> Set as my default address</label>
              {addressMessage && <p className="form-message form-success">{addressMessage}</p>}
              <SubmitButton loading={addressForm.formState.isSubmitting}>Save address</SubmitButton>
            </form>
          </section>
        </div>
      )}
      {profile && <div className="profile-grid mt-6"><NotificationPreferences /></div>}
    </section>
  );
}
