import { forwardRef, useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { SERVICE_CATEGORIES } from "@homix/shared";
import { apiClient } from "../apiClient.js";
import { setAuthUser } from "../store.js";

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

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
    fullName: z.string().trim().min(2).max(120),
    email: z.email(),
    phone: z.string().regex(/^\+[1-9]\d{7,14}$/, "Use international format, e.g. +447700900123"),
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
const codeSchema = z.object({ code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code") });
const onboardingSchema = z.object({
  businessName: z.string().trim().min(2).max(120),
  homePostcode: z.string().trim().min(5),
  travelRadiusMiles: z.coerce.number().min(1).max(100),
  services: z.array(z.enum(SERVICE_CATEGORIES)).min(1, "Choose at least one service"),
  postcodeList: z.string().trim().min(5, "Add at least one UK postcode"),
  experienceYears: z.coerce.number().int().min(0).max(80),
  skillsList: z.string().trim().min(1, "Add at least one skill"),
  qualificationName: z.string().trim().max(120),
  qualificationExpiresAt: z.string().optional(),
  insuranceProvider: z.string().trim().max(120),
  insurancePolicy: z.string().trim().max(100),
  insuranceExpiresAt: z.string().optional(),
});

function AuthPanel({ eyebrow = "HOMIX PROVIDER", title, description, children }) {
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

export function ProviderLoginPage() {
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
      const { data } = await apiClient.post("/auth/login", values);
      dispatch(setAuthUser(data.data.user));
      navigate(location.state?.from ?? "/", { replace: true });
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not sign in. Please try again.");
    }
  };
  return (
    <AuthPanel title="Provider sign in" description="Manage your services and build your independent business.">
      <form className="auth-form" onSubmit={handleSubmit(submit)}>
        <Field label="Email address" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        <Field label="Password" type="password" autoComplete="current-password" error={errors.password?.message} {...register("password")} />
        <div className="auth-inline-link"><Link to="/forgot-password">Forgot password?</Link></div>
        <Feedback error={error} />
        <SubmitButton loading={isSubmitting}>Sign in</SubmitButton>
      </form>
      <p className="auth-switch">New provider? <Link to="/register">Apply to join</Link></p>
    </AuthPanel>
  );
}

export function ProviderRegisterPage() {
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(registrationSchema),
    defaultValues: { fullName: "", email: "", phone: "", password: "", confirmPassword: "" },
  });
  const submit = async ({ confirmPassword, ...values }) => {
    setError("");
    setSuccess("");
    try {
      const { data } = await apiClient.post("/auth/register/provider", values);
      setSuccess(data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not create your provider account.");
    }
  };
  return (
    <AuthPanel title="Become a local provider" description="Create your account to start your independent provider application. Approval is not automatic.">
      <form className="auth-form" onSubmit={handleSubmit(submit)}>
        <Field label="Full name" autoComplete="name" error={errors.fullName?.message} {...register("fullName")} />
        <Field label="Email address" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        <Field label="Mobile number" type="tel" placeholder="+447700900123" autoComplete="tel" error={errors.phone?.message} {...register("phone")} />
        <Field label="Password" type="password" autoComplete="new-password" error={errors.password?.message} {...register("password")} />
        <Field label="Confirm password" type="password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register("confirmPassword")} />
        <Feedback error={error} success={success} />
        <SubmitButton loading={isSubmitting}>Create provider account</SubmitButton>
      </form>
      <p className="auth-switch">Already applied? <Link to="/login">Sign in</Link></p>
    </AuthPanel>
  );
}

export function ProviderForgotPasswordPage() {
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
    <AuthPanel title="Reset your password" description="We’ll send a secure reset link if an account matches that email.">
      <form className="auth-form" onSubmit={handleSubmit(submit)}>
        <Field label="Email address" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        <Feedback error={error} success={success} />
        <SubmitButton loading={isSubmitting}>Send reset link</SubmitButton>
      </form>
      <p className="auth-switch"><Link to="/login">Back to sign in</Link></p>
    </AuthPanel>
  );
}

export function ProviderResetPasswordPage() {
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
    <AuthPanel title="Choose a new password" description="Set a strong password to secure your provider account.">
      <form className="auth-form" onSubmit={handleSubmit(submit)}>
        <Field label="New password" type="password" autoComplete="new-password" error={errors.password?.message} {...register("password")} />
        <Field label="Confirm password" type="password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register("confirmPassword")} />
        <Feedback error={error} success={success} />
        <SubmitButton loading={isSubmitting}>Update password</SubmitButton>
      </form>
      {success && <p className="auth-switch"><Link to="/login">Back to sign in</Link></p>}
    </AuthPanel>
  );
}

export function ProviderVerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    if (!token) {
      setError("This verification link is missing its token.");
      setLoading(false);
      return () => { active = false; };
    }
    apiClient.post("/auth/verify-email", { token })
      .then(({ data }) => { if (active) setMessage(data.message); })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message ?? "Could not verify this email.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);
  return (
    <AuthPanel title="Verify your email" description="Email verification is required before provider sign in.">
      {loading && <p className="form-message">Verifying…</p>}
      <Feedback error={error} success={message} />
      <Link className="button button-primary auth-submit" to="/login">Continue to sign in</Link>
    </AuthPanel>
  );
}

export function ProviderOnboardingPage() {
  const dispatch = useDispatch();
  const user = useSelector((state) => state.app.user);
  const [profile, setProfile] = useState(null);
  const [pageError, setPageError] = useState("");
  const [success, setSuccess] = useState("");
  const [phoneCode, setPhoneCode] = useState("");
  const [phoneMessage, setPhoneMessage] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [profilePhoto, setProfilePhoto] = useState(null);
  const [documentFile, setDocumentFile] = useState(null);
  const [documentKind, setDocumentKind] = useState("identity");
  const [documentExpiresAt, setDocumentExpiresAt] = useState("");
  const [qualificationDocumentName, setQualificationDocumentName] = useState("");
  const [documentBusy, setDocumentBusy] = useState(false);
  const [availabilityPreferences, setAvailabilityPreferences] = useState({
    preferredDays: [],
    preferredStartTime: "09:00",
    preferredEndTime: "17:00",
  });
  const form = useForm({
    resolver: zodResolver(onboardingSchema),
    defaultValues: {
      businessName: "",
      homePostcode: "",
      travelRadiusMiles: 10,
      services: [],
      postcodeList: "",
      experienceYears: 0,
      skillsList: "",
      qualificationName: "",
      qualificationExpiresAt: "",
      insuranceProvider: "",
      insurancePolicy: "",
      insuranceExpiresAt: "",
    },
  });

  const loadProfile = async () => {
    setPageError("");
    try {
      const { data } = await apiClient.get("/providers/me");
      const result = data.data;
      setProfile(result);
      form.reset({
        businessName: result.profile.businessName ?? "",
        homePostcode: result.profile.homePostcode ?? result.profile.servicePostcodes?.[0] ?? "",
        travelRadiusMiles: result.profile.travelRadiusMiles ?? 10,
        services: result.profile.services ?? [],
        postcodeList: result.profile.servicePostcodes?.join(", ") ?? "",
        experienceYears: result.profile.experienceYears ?? 0,
        skillsList: result.profile.skills?.join(", ") ?? "",
        qualificationName: result.profile.qualifications?.[0]?.name ?? "",
        qualificationExpiresAt: result.profile.qualifications?.[0]?.expiresAt?.slice(0, 10) ?? "",
        insuranceProvider: result.profile.insurance?.provider ?? "",
        insurancePolicy: result.profile.insurance?.policyNumber ?? "",
        insuranceExpiresAt: result.profile.insurance?.expiresAt?.slice(0, 10) ?? "",
      });
      setAvailabilityPreferences(result.profile.availabilityPreferences ?? {
        preferredDays: [],
        preferredStartTime: "09:00",
        preferredEndTime: "17:00",
      });
    } catch (error) {
      setPageError(error.response?.data?.message ?? "Could not load your provider profile.");
    }
  };

  useEffect(() => { void loadProfile(); }, []);

  const saveProfile = async (values) => {
    setPageError("");
    setSuccess("");
    const qualifications = values.qualificationName ? [{
      name: values.qualificationName,
      ...(values.qualificationExpiresAt ? { expiresAt: new Date(`${values.qualificationExpiresAt}T00:00:00.000Z`).toISOString() } : {}),
    }] : [];
    const insurance = {
      ...(values.insuranceProvider ? { provider: values.insuranceProvider } : {}),
      ...(values.insurancePolicy ? { policyNumber: values.insurancePolicy } : {}),
      ...(values.insuranceExpiresAt ? { expiresAt: new Date(`${values.insuranceExpiresAt}T00:00:00.000Z`).toISOString() } : {}),
    };
    try {
      let profilePhotoUrl = profile?.profile?.profilePhotoUrl;
      if (profilePhoto) {
        const formData = new FormData();
        formData.append("image", profilePhoto);
        const { data: uploadResponse } = await apiClient.post("/uploads/service-photo", formData);
        profilePhotoUrl = uploadResponse.data.file.imageUrl;
      }
      const { data } = await apiClient.patch("/providers/me", {
        businessName: values.businessName,
        homePostcode: values.homePostcode,
        travelRadiusMiles: values.travelRadiusMiles,
        services: values.services,
        servicePostcodes: values.postcodeList.split(",").map((postcode) => postcode.trim()).filter(Boolean),
        experienceYears: values.experienceYears,
        skills: values.skillsList.split(",").map((skill) => skill.trim()).filter(Boolean),
        qualifications,
        availabilityPreferences,
        ...(profilePhotoUrl ? { profilePhotoUrl } : {}),
        ...(Object.keys(insurance).length ? { insurance } : {}),
      });
      setProfile(data.data);
      setProfilePhoto(null);
      setSuccess("Your provider profile has been saved.");
    } catch (error) {
      setPageError(error.response?.data?.message ?? "Could not save your profile.");
    }
  };

  const uploadDocument = async (event) => {
    event.preventDefault();
    setPageError("");
    setSuccess("");
    if (!documentFile) {
      setPageError("Choose a document to upload.");
      return;
    }
    setDocumentBusy(true);
    try {
      const body = new FormData();
      body.append("document", documentFile);
      body.append("kind", documentKind);
      if (documentExpiresAt) body.append("expiresAt", new Date(`${documentExpiresAt}T00:00:00.000Z`).toISOString());
      if (documentKind === "qualification" && qualificationDocumentName) {
        body.append("qualificationName", qualificationDocumentName);
      }
      await apiClient.post("/providers/me/documents", body);
      setDocumentFile(null);
      setDocumentExpiresAt("");
      setQualificationDocumentName("");
      setSuccess("Document uploaded privately and submitted for verification.");
      await loadProfile();
    } catch (requestError) {
      setPageError(requestError.response?.data?.message ?? "Could not upload this document.");
    } finally {
      setDocumentBusy(false);
    }
  };

  const openDocument = async (documentId) => {
    setPageError("");
    try {
      const { data } = await apiClient.get(`/providers/me/documents/${documentId}/download`);
      window.open(data.data.url, "_blank", "noopener,noreferrer");
    } catch (requestError) {
      setPageError(requestError.response?.data?.message ?? "Could not open this document.");
    }
  };

  const verifyPhone = async (event) => {
    event.preventDefault();
    setPhoneError("");
    setPhoneMessage("");
    const parsed = codeSchema.safeParse({ code: phoneCode });
    if (!parsed.success) {
      setPhoneError(parsed.error.issues[0]?.message ?? "Enter the 6-digit code.");
      return;
    }
    try {
      const { data } = await apiClient.post("/auth/verify-phone", parsed.data);
      dispatch(setAuthUser(data.data.user));
      setPhoneMessage(data.message);
      setPhoneCode("");
      await loadProfile();
    } catch (error) {
      setPhoneError(error.response?.data?.message ?? "Could not verify your phone.");
    }
  };

  const resendPhoneCode = async () => {
    setPhoneError("");
    setPhoneMessage("");
    try {
      const { data } = await apiClient.post("/auth/resend-phone-verification");
      setPhoneMessage(data.message);
    } catch (error) {
      setPhoneError(error.response?.data?.message ?? "Could not send a new verification code.");
    }
  };

  const submitOnboarding = async () => {
    setPageError("");
    setSuccess("");
    try {
      const { data } = await apiClient.post("/providers/me/onboarding/submit");
      setProfile(data.data);
      setSuccess("Your profile has been submitted. It remains pending until the platform review is complete.");
    } catch (error) {
      setPageError(error.response?.data?.message ?? "Could not submit your profile.");
    }
  };

  return (
    <section className="section profile-page">
      <div className="profile-heading"><p className="eyebrow">INDEPENDENT PROVIDER</p><h1 className="section-title">Complete your profile</h1><p className="muted">Share your experience and service area. Submitting a profile does not automatically approve your account.</p></div>
      <div className="onboarding-status">
        <div><strong>Application status</strong><span className={`status-pill status-${user?.status}`}>{user?.status}</span></div>
        <div><strong>Email</strong><span>{user?.emailVerified ? "Verified" : "Needs verification"}</span></div>
        <div><strong>Phone</strong><span>{user?.phoneVerified ? "Verified" : "Needs verification"}</span></div>
        {profile && <div><strong>Profile completed</strong><span>{profile.onboarding.completion}%</span></div>}
        {profile && <div><strong>Identity review</strong><span>{profile.profile.identityVerificationStatus?.replaceAll("_", " ") ?? "Pending"}</span></div>}
        {profile && <div><strong>Right to work</strong><span>{profile.profile.rightToWorkStatus?.replaceAll("_", " ") ?? "Pending"}</span></div>}
        {profile && <div><strong>Stripe Connect</strong><span>{profile.profile.payoutOnboardingStatus?.replaceAll("_", " ") ?? "Not started"}</span></div>}
      </div>
      <Feedback error={pageError} success={success} />
      {!profile && !pageError && <p className="muted">Loading your provider profile…</p>}
      {profile && (
        <section className="profile-panel onboarding-panel">
          <form className="auth-form" onSubmit={form.handleSubmit(saveProfile)}>
            <Field label="Business / trading name" error={form.formState.errors.businessName?.message} {...form.register("businessName")} />
            <Field label="Home postcode" autoComplete="postal-code" error={form.formState.errors.homePostcode?.message} {...form.register("homePostcode")} />
            <Field label="Travel radius (miles)" type="number" min="1" max="100" error={form.formState.errors.travelRadiusMiles?.message} {...form.register("travelRadiusMiles")} />
            <label className="auth-field"><span>Profile photo</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setProfilePhoto(event.target.files?.[0] ?? null)} />{profile.profile.profilePhotoUrl && <img className="provider-profile-photo" src={profile.profile.profilePhotoUrl} alt="Provider profile" />}</label>
            <fieldset className="service-fieldset">
              <legend>Services you provide</legend>
              <div className="checkbox-row">
                {SERVICE_CATEGORIES.map((category) => <label key={category}><input type="checkbox" value={category} {...form.register("services")} />{category}</label>)}
              </div>
              {form.formState.errors.services?.message && <small className="field-error">{form.formState.errors.services.message}</small>}
            </fieldset>
            <Field label="Service postcodes (comma separated)" placeholder="M1 1AA, M2 6AW" error={form.formState.errors.postcodeList?.message} {...form.register("postcodeList")} />
            <Field label="Years of experience" type="number" min="0" max="80" error={form.formState.errors.experienceYears?.message} {...form.register("experienceYears")} />
            <Field label="Skills (comma separated)" placeholder="Deep cleaning, flat-pack assembly" error={form.formState.errors.skillsList?.message} {...form.register("skillsList")} />
            <Field label="Qualification / certificate (optional)" error={form.formState.errors.qualificationName?.message} {...form.register("qualificationName")} />
            <Field label="Qualification expiry (optional)" type="date" error={form.formState.errors.qualificationExpiresAt?.message} {...form.register("qualificationExpiresAt")} />
            <div className="form-row">
              <Field label="Insurance provider (optional)" error={form.formState.errors.insuranceProvider?.message} {...form.register("insuranceProvider")} />
              <Field label="Insurance policy number (optional)" error={form.formState.errors.insurancePolicy?.message} {...form.register("insurancePolicy")} />
            </div>
            <Field label="Insurance expiry (optional)" type="date" error={form.formState.errors.insuranceExpiresAt?.message} {...form.register("insuranceExpiresAt")} />
            <fieldset className="service-fieldset">
              <legend>Preferred working times</legend>
              <div className="checkbox-row">
                {weekdays.map((day, dayOfWeek) => <label key={day}><input type="checkbox" checked={availabilityPreferences.preferredDays.includes(dayOfWeek)} onChange={(event) => setAvailabilityPreferences((current) => ({ ...current, preferredDays: event.target.checked ? [...current.preferredDays, dayOfWeek] : current.preferredDays.filter((item) => item !== dayOfWeek) }))} />{day.slice(0, 3)}</label>)}
              </div>
              <div className="form-row">
                <Field label="Preferred from" type="time" value={availabilityPreferences.preferredStartTime} onChange={(event) => setAvailabilityPreferences((current) => ({ ...current, preferredStartTime: event.target.value }))} />
                <Field label="Preferred to" type="time" value={availabilityPreferences.preferredEndTime} onChange={(event) => setAvailabilityPreferences((current) => ({ ...current, preferredEndTime: event.target.value }))} />
              </div>
            </fieldset>
            <SubmitButton loading={form.formState.isSubmitting}>Save profile</SubmitButton>
          </form>
          <section className="provider-documents-panel">
            <h2>Identity and compliance documents</h2>
            <p className="muted">Documents are private and available only to you and authorised reviewers. Keep expiry dates current.</p>
            <form className="provider-document-upload-form" onSubmit={uploadDocument}>
              <label className="auth-field"><span>Document type</span><select value={documentKind} onChange={(event) => setDocumentKind(event.target.value)}><option value="identity">Identity</option><option value="right_to_work">Right to work</option><option value="insurance">Insurance</option><option value="qualification">Qualification</option><option value="other">Other</option></select></label>
              {documentKind === "qualification" && <Field label="Qualification name" value={qualificationDocumentName} onChange={(event) => setQualificationDocumentName(event.target.value)} required />}
              <label className="auth-field"><span>Expiry date (if applicable)</span><input type="date" value={documentExpiresAt} onChange={(event) => setDocumentExpiresAt(event.target.value)} /></label>
              <label className="auth-field"><span>PDF, JPEG or PNG document (max 15 MB)</span><input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => setDocumentFile(event.target.files?.[0] ?? null)} required /></label>
              <button className="button button-primary" type="submit" disabled={documentBusy}>{documentBusy ? "Uploading…" : "Upload for review"}</button>
            </form>
            <div className="provider-documents-list">
              {profile.documents.map((document) => <div key={document._id}><span><strong>{document.kind.replaceAll("_", " ")}</strong>{document.qualificationName && ` · ${document.qualificationName}`}</span><small>{document.reviewStatus} · {document.isExpired ? "Expired" : document.expiresAt ? `Expires ${new Date(document.expiresAt).toLocaleDateString("en-GB")}` : "No expiry date"}</small><button className="text-button" type="button" onClick={() => openDocument(document._id)}>View</button></div>)}
              {!profile.documents.length && <p className="muted">No documents uploaded yet.</p>}
            </div>
          </section>
          <div className="phone-verify-block">
            <h2>Verify your phone</h2>
            {user?.phoneVerified ? <p className="form-message form-success">Your phone number is verified.</p> : (
              <>
                <p className="muted">Enter the 6-digit code sent to {user?.phone ?? "your phone"}.</p>
                <form className="phone-code-form" onSubmit={verifyPhone}>
                  <Field label="Verification code" inputMode="numeric" autoComplete="one-time-code" value={phoneCode} onChange={(event) => setPhoneCode(event.target.value)} />
                  <button className="button button-primary" type="submit">Verify phone</button>
                </form>
                <button className="text-button" type="button" onClick={resendPhoneCode}>Send a new code</button>
              </>
            )}
            <Feedback error={phoneError} success={phoneMessage} />
          </div>
          <div className="onboarding-footer">
            <p className="muted">Completed profiles and verified phones can be submitted for platform review.</p>
            <button className="button button-primary" type="button" disabled={profile.onboarding.submitted} onClick={submitOnboarding}>
              {profile.onboarding.submitted ? "Submitted for review" : "Submit for review"}
            </button>
          </div>
        </section>
      )}
    </section>
  );
}
