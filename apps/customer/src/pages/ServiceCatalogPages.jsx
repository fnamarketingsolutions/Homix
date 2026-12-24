import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { apiClient } from "../apiClient.js";
import SectionHeading from "../components/SectionHeading.jsx";

const serviceIcon = {
  cleaning: "✦",
  handyman: "⌂",
  "furniture-assembly": "▦",
};

function getError(error, fallback) {
  return error.response?.data?.message ?? fallback;
}

function requiredAnswerPresent(question, value) {
  if (!question.required) return true;
  if (question.type === "multiple_selection" || question.type === "file_upload") {
    return Array.isArray(value) && value.length > 0;
  }
  return value !== undefined && value !== "" && value !== null;
}

function ServiceCard({ service }) {
  return (
    <article className="service-tile catalog-service-card">
      {service.imageUrl ? (
        <img className="catalog-service-image" src={service.imageUrl} alt="" loading="lazy" />
      ) : (
        <span className="service-icon">{serviceIcon[service.category?.slug] ?? "✦"}</span>
      )}
      <h3>{service.name}</h3>
      <p>{service.description}</p>
      <p className="catalog-price">
        {service.pricing?.model === "quote"
          ? "Quote after assessment"
          : service.pricing?.fromAmount > 0
            ? `From £${(service.pricing.fromAmount / 100).toFixed(2)}`
            : service.pricing?.model === "hourly"
              ? "Hourly pricing"
              : "See estimate"}
      </p>
      <Link to={`/services/${service.slug}`}>View service <span aria-hidden="true">→</span></Link>
    </article>
  );
}

export function CategoryServicesPage() {
  const { categorySlug } = useParams();
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setCatalog(null);
    setError("");
    apiClient
      .get(`/catalog/categories/${categorySlug}/services`)
      .then(({ data }) => { if (active) setCatalog(data.data); })
      .catch((requestError) => {
        if (active) setError(getError(requestError, "Could not load these services."));
      });
    return () => { active = false; };
  }, [categorySlug]);

  return (
    <section className="section catalog-listing">
      <Link className="text-link back-link" to="/">← All categories</Link>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {!catalog && !error && <p className="muted catalog-loading">Loading services…</p>}
      {catalog && (
        <>
          <SectionHeading
            eyebrow="LOCAL HOME SERVICES"
            title={catalog.category.name}
            action={<span className="catalog-count">{catalog.pagination.total} services</span>}
          />
          {catalog.items.length ? (
            <div className="service-grid catalog-grid">
              {catalog.items.map((service) => <ServiceCard key={service._id} service={{ ...service, category: catalog.category }} />)}
            </div>
          ) : (
            <div className="catalog-empty"><span className="placeholder-icon">✦</span><h2>More services are on the way</h2><p>We’re preparing local options for this category.</p></div>
          )}
        </>
      )}
    </section>
  );
}

function QuestionField({ question, value, disabled, onChange, onUpload, uploading, error }) {
  const id = `question-${question.key}`;
  const commonProps = { id, disabled, required: question.required };
  let control;

  switch (question.type) {
    case "text":
      control = <textarea {...commonProps} rows="3" maxLength={question.maxLength} value={value ?? ""} onChange={(event) => onChange(event.target.value)} />;
      break;
    case "number":
      control = <input {...commonProps} type="number" min={question.min} max={question.max} step="1" value={value ?? ""} onChange={(event) => onChange(event.target.value === "" ? "" : Number(event.target.value))} />;
      break;
    case "single_selection":
      control = (
        <select {...commonProps} value={value ?? ""} onChange={(event) => onChange(event.target.value)}>
          <option value="">Choose an option</option>
          {question.options.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      );
      break;
    case "multiple_selection": {
      const selected = Array.isArray(value) ? value : [];
      control = (
        <div className="question-options">
          {question.options.map((option) => (
            <label key={option} className="question-choice">
              <input
                type="checkbox"
                checked={selected.includes(option)}
                disabled={disabled}
                onChange={(event) => onChange(event.target.checked ? [...selected, option] : selected.filter((item) => item !== option))}
              />
              {option}
            </label>
          ))}
        </div>
      );
      break;
    }
    case "yes_no":
      control = (
        <div className="question-options">
          {[{ label: "Yes", answer: true }, { label: "No", answer: false }].map(({ label, answer }) => (
            <label key={label} className="question-choice">
              <input type="radio" name={id} checked={value === answer} disabled={disabled} onChange={() => onChange(answer)} />
              {label}
            </label>
          ))}
        </div>
      );
      break;
    case "file_upload":
      control = (
        <div className="file-question">
          <input
            {...commonProps}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            disabled={disabled || uploading}
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              void onUpload(files);
            }}
          />
          {uploading && <small className="muted">Uploading photo securely…</small>}
          {Array.isArray(value) && value.length > 0 && <small className="muted">{value.length} photo(s) added</small>}
        </div>
      );
      break;
    default:
      control = null;
  }

  return (
    <div className="catalog-question">
      <label htmlFor={question.type === "multiple_selection" || question.type === "yes_no" ? undefined : id}>
        {question.label}{question.required && <span className="required-mark"> *</span>}
      </label>
      {question.description && <p className="question-description">{question.description}</p>}
      {control}
      {error && <small className="field-error">{error}</small>}
    </div>
  );
}

export function ServiceDetailPage() {
  const { serviceSlug } = useParams();
  const { user, authReady } = useSelector((state) => state.app);
  const [detail, setDetail] = useState(null);
  const [pageError, setPageError] = useState("");
  const [answers, setAnswers] = useState({});
  const [addons, setAddons] = useState({});
  const [postcode, setPostcode] = useState("");
  const [availability, setAvailability] = useState(null);
  const [availabilityError, setAvailabilityError] = useState("");
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [estimate, setEstimate] = useState(null);
  const [estimateError, setEstimateError] = useState("");
  const [estimateLoading, setEstimateLoading] = useState(false);
  const [uploadingKeys, setUploadingKeys] = useState({});
  const [answerErrors, setAnswerErrors] = useState({});
  const [reviews, setReviews] = useState([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [reportingReviewId, setReportingReviewId] = useState("");
  const [reportReason, setReportReason] = useState("");
  const [reportNotice, setReportNotice] = useState("");
  const [isFavorite, setIsFavorite] = useState(false);
  const [favoriteSaving, setFavoriteSaving] = useState(false);

  useEffect(() => {
    let active = true;
    setDetail(null);
    setPageError("");
    setAnswers({});
    setAddons({});
    setEstimate(null);
    apiClient
      .get(`/catalog/services/${serviceSlug}`)
      .then(({ data }) => { if (active) setDetail(data.data); })
      .catch((error) => { if (active) setPageError(getError(error, "Could not load this service.")); });
    return () => { active = false; };
  }, [serviceSlug]);

  useEffect(() => {
    if (!detail?.service?._id) return undefined;
    let active = true;
    setReviewsLoading(true);
    apiClient.get(`/reviews/services/${detail.service._id}`)
      .then(({ data }) => { if (active) setReviews(data.data.items); })
      .catch((error) => { if (active) setReviewError(getError(error, "Could not load service reviews.")); })
      .finally(() => { if (active) setReviewsLoading(false); });
    return () => { active = false; };
  }, [detail?.service?._id]);

  useEffect(() => {
    if (user?.role !== "customer" || !detail?.service?._id) {
      setIsFavorite(false);
      return undefined;
    }
    let active = true;
    apiClient.get("/customers/me/favorites")
      .then(({ data }) => {
        if (active) setIsFavorite(data.data.services.some((item) => item._id === detail.service._id));
      })
      .catch((error) => {
        if (active) {
          setIsFavorite(false);
          setReviewError(getError(error, "Could not load saved services."));
        }
      });
    return () => { active = false; };
  }, [detail?.service?._id, user?.role]);

  const toggleFavorite = async () => {
    if (!detail?.service?._id || user?.role !== "customer") return;
    setFavoriteSaving(true);
    setReviewError("");
    try {
      const method = isFavorite ? "delete" : "put";
      await apiClient[method](`/customers/me/favorites/services/${detail.service._id}`);
      setIsFavorite(!isFavorite);
    } catch (error) {
      setReviewError(getError(error, "Could not update saved services."));
    } finally {
      setFavoriteSaving(false);
    }
  };

  const reportReview = async (event, reviewId) => {
    event.preventDefault();
    setReviewError("");
    setReportNotice("");
    try {
      await apiClient.post(`/reviews/${reviewId}/reports`, { reason: reportReason });
      setReportNotice("Thank you. The review has been reported for moderation.");
      setReportingReviewId("");
      setReportReason("");
    } catch (error) {
      setReviewError(getError(error, "Could not report this review."));
    }
  };

  useEffect(() => {
    const normalizedPostcode = postcode.trim().toUpperCase();
    if (!detail || !/^(GIR 0AA|[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})$/.test(normalizedPostcode)) {
      setAvailability(null);
      setAvailabilityLoading(false);
      setAvailabilityError("");
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setAvailabilityLoading(true);
      setAvailabilityError("");
      apiClient
        .get(`/catalog/services/${serviceSlug}/availability`, {
          params: { postcode: normalizedPostcode },
          signal: controller.signal,
        })
        .then(({ data }) => setAvailability(data.data.available))
        .catch((error) => {
          if (!controller.signal.aborted) {
            setAvailabilityError(getError(error, "Could not check this postcode."));
          }
        })
        .finally(() => { if (!controller.signal.aborted) setAvailabilityLoading(false); });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [detail, postcode, serviceSlug]);

  const answersComplete = useMemo(
    () => Boolean(detail?.questions.every((question) => requiredAnswerPresent(question, answers[question.key]))),
    [answers, detail],
  );

  useEffect(() => {
    if (!detail || user?.role !== "customer" || !authReady || !answersComplete || availability !== true) {
      setEstimate(null);
      setEstimateLoading(false);
      setEstimateError("");
      return undefined;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setEstimateLoading(true);
      setEstimateError("");
      apiClient
        .post(
          `/catalog/services/${serviceSlug}/estimate`,
          { answers, addons, postcode: postcode.trim().toUpperCase() },
          { signal: controller.signal },
        )
        .then(({ data }) => setEstimate(data.data.estimate))
        .catch((error) => {
          if (!controller.signal.aborted) {
            setEstimate(null);
            setEstimateError(getError(error, "Could not calculate your estimate."));
          }
        })
        .finally(() => { if (!controller.signal.aborted) setEstimateLoading(false); });
    }, 450);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [addons, answers, answersComplete, authReady, availability, detail, postcode, serviceSlug, user?.role]);

  const setAnswer = (key, value) => {
    setAnswers((current) => ({ ...current, [key]: value }));
    setAnswerErrors((current) => ({ ...current, [key]: "" }));
  };

  const uploadFiles = async (question, files) => {
    if (!files.length) return;
    setUploadingKeys((current) => ({ ...current, [question.key]: true }));
    setAnswerErrors((current) => ({ ...current, [question.key]: "" }));
    try {
      const uploadedFiles = [];
      for (const file of files) {
        if (file.size > 10 * 1024 * 1024) throw new Error("Each photo must be 10 MB or smaller");
        const formData = new FormData();
        formData.append("image", file);
        const { data } = await apiClient.post("/uploads/service-photo", formData);
        uploadedFiles.push(data.data.file.key);
      }
      const existing = answers[question.key] ?? [];
      setAnswer(question.key, [...existing, ...uploadedFiles].slice(0, question.maxFiles));
    } catch (error) {
      setAnswerErrors((current) => ({
        ...current,
        [question.key]: getError(error, error.message ?? "Could not upload this photo."),
      }));
    } finally {
      setUploadingKeys((current) => ({ ...current, [question.key]: false }));
    }
  };

  const toggleAddon = (addon, checked, quantity = 1) => {
    setAddons((current) => {
      const updated = { ...current };
      if (!checked) delete updated[addon._id];
      else updated[addon._id] = Math.min(quantity, addon.maxQuantity);
      return updated;
    });
  };

  if (pageError) {
    return <section className="section"><p className="form-message form-error" role="alert">{pageError}</p><Link className="text-link" to="/">Back to services</Link></section>;
  }
  if (!detail) return <section className="section"><p className="muted">Loading service details…</p></section>;

  return (
    <section className="section service-detail-page">
      <Link className="text-link back-link" to={`/categories/${detail.service.category.slug}`}>← {detail.service.category.name}</Link>
      <div className="service-detail-layout">
        <div className="service-detail-main">
          {detail.service.imageUrl && <img className="detail-service-image" src={detail.service.imageUrl} alt="" />}
          <p className="eyebrow">{detail.service.category.name.toUpperCase()}</p>
          <h1 className="service-detail-title">{detail.service.name}</h1>
          {user?.role === "customer" && <button className="button button-secondary" type="button" disabled={favoriteSaving} onClick={() => void toggleFavorite()}>{favoriteSaving ? "Saving…" : isFavorite ? "Remove saved service" : "Save service"}</button>}
          <p className="muted">{detail.service.description}</p>
          <p className="duration-note">Estimated service duration: {detail.service.estimatedDurationMinutes} minutes</p>

          <section className="service-form-section">
            <h2>Tell us what you need</h2>
            <p className="muted">Your answers help us prepare an accurate estimate.</p>
            {detail.questions.map((question) => (
              <QuestionField
                key={question._id}
                question={question}
                value={answers[question.key]}
                disabled={question.type === "file_upload" && user?.role !== "customer"}
                uploading={uploadingKeys[question.key]}
                error={answerErrors[question.key]}
                onChange={(value) => setAnswer(question.key, value)}
                onUpload={(files) => uploadFiles(question, files)}
              />
            ))}
            {detail.addons.length > 0 && (
              <div className="addon-section">
                <h3>Add a little extra</h3>
                {detail.addons.map((addon) => (
                  <label className="addon-row" key={addon._id}>
                    <span className="addon-checkbox"><input type="checkbox" checked={Boolean(addons[addon._id])} onChange={(event) => toggleAddon(addon, event.target.checked)} /></span>
                    <span className="addon-copy"><strong>{addon.name}</strong>{addon.description && <small>{addon.description}</small>}</span>
                    {addon.pricingType === "quantity" && addons[addon._id] ? (
                      <input
                        className="addon-quantity"
                        type="number"
                        min="1"
                        max={addon.maxQuantity}
                        value={addons[addon._id]}
                        aria-label={`${addon.name} quantity`}
                        onChange={(event) => toggleAddon(addon, true, Number(event.target.value))}
                      />
                    ) : null}
                    <span className="addon-price">£{(addon.unitAmount / 100).toFixed(2)}{addon.pricingType === "quantity" ? " each" : ""}</span>
                  </label>
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="estimate-panel">
          <h2>Check service availability</h2>
          <label className="auth-field"><span>Your postcode</span><input value={postcode} placeholder="e.g. M1 1AA" autoComplete="postal-code" onChange={(event) => setPostcode(event.target.value)} /></label>
          {availabilityLoading && <p className="muted">Checking postcode…</p>}
          {availability === true && <p className="availability-good">Available in your area</p>}
          {availability === false && <p className="availability-bad">This service is not available at that postcode yet.</p>}
          {availabilityError && <p className="form-message form-error">{availabilityError}</p>}
          <div className="estimate-divider" />
          <h2>Your estimate</h2>
          {user?.role !== "customer" && authReady && (
            <p className="estimate-login">Sign in as a customer to get a personalised estimate. <Link to="/login">Sign in</Link></p>
          )}
          {!authReady && <p className="muted">Checking your account…</p>}
          {user?.role === "customer" && !answersComplete && <p className="muted">Complete the required questions to see an estimate.</p>}
          {estimateLoading && <p className="muted">Calculating your estimate…</p>}
          {estimateError && <p className="form-message form-error" role="alert">{estimateError}</p>}
          {estimate?.requiresQuote && <p className="quote-message">A provider will prepare a quote for your requirements.</p>}
          {estimate && !estimate.requiresQuote && (
            <>
              <div className="estimate-total"><span>Estimated total</span><strong>£{(estimate.total / 100).toFixed(2)}</strong></div>
              <p className="estimate-note">Price shown before you confirm. Estimate valid for 30 minutes.</p>
              <details className="estimate-breakdown">
                <summary>View price breakdown</summary>
                {estimate.breakdown.items.map((item, index) => (
                  <div className="breakdown-row" key={`${item.type}-${index}`}><span>{item.name ?? item.type.replaceAll("_", " ")}</span><span>{item.amount < 0 ? "−" : ""}£{(Math.abs(item.amount) / 100).toFixed(2)}</span></div>
                ))}
                {estimate.fees.map((fee) => <div className="breakdown-row" key={fee.name}><span>{fee.name}</span><span>£{(fee.amount / 100).toFixed(2)}</span></div>)}
                <div className="breakdown-row"><span>Tax</span><span>£{(estimate.tax / 100).toFixed(2)}</span></div>
                <div className="breakdown-row breakdown-total"><span>Total</span><span>£{(estimate.total / 100).toFixed(2)}</span></div>
              </details>
              <p className="estimate-footnote">This estimate is calculated by Homix and stored with pricing version {estimate.pricingRuleVersion}.</p>
              <Link className="button button-primary auth-submit" to={`/bookings/new/${estimate.estimateId}`}>Continue to booking <span aria-hidden="true">→</span></Link>
            </>
          )}
          {user?.role === "customer" && availability === true && answersComplete && !estimate && !estimateLoading && !estimateError && (
            <p className="muted">Add or update your service details to calculate your estimate.</p>
          )}
          {user?.role !== "customer" && authReady && <Link className="button button-primary auth-submit" to="/login">Sign in for estimate</Link>}
        </aside>
      </div>
      <section className="service-reviews-section">
        <h2>Customer reviews</h2>
        <p className="muted">
          {detail.service.ratingCount > 0
            ? `${detail.service.averageRating.toFixed(1)} out of 5 · ${detail.service.ratingCount} verified reviews`
            : "No published reviews yet"}
        </p>
        {reviewError && <p className="form-message form-error" role="alert">{reviewError}</p>}
        {reportNotice && <p className="form-message form-success" role="status">{reportNotice}</p>}
        {reviewsLoading && <p className="muted">Loading reviews…</p>}
        {!reviewsLoading && reviews.length === 0 && <p className="muted">Completed-booking reviews will appear here after moderation.</p>}
        {reviews.map((review) => (
          <article className="booking-extension-card" key={review._id}>
            <p><strong>{review.customer?.displayName || "Homix customer"}</strong> · <span className="status-pill">Verified booking</span></p>
            <p>Provider {review.providerRating}/5 · Service {review.serviceRating}/5</p>
            {review.feedback && <p>{review.feedback}</p>}
            <small className="muted">{new Date(review.createdAt).toLocaleDateString("en-GB")}</small>
            {user && ["customer", "provider"].includes(user.role) && (
              reportingReviewId === review._id ? (
                <form className="auth-form" onSubmit={(event) => reportReview(event, review._id)}>
                  <label className="auth-field"><span>Why should this review be checked?</span><textarea rows="3" minLength="5" maxLength="1000" required value={reportReason} onChange={(event) => setReportReason(event.target.value)} /></label>
                  <div className="booking-action-buttons"><button className="button button-secondary" type="button" onClick={() => setReportingReviewId("")}>Cancel</button><button className="button button-primary" type="submit">Report review</button></div>
                </form>
              ) : <button className="text-button" type="button" onClick={() => setReportingReviewId(review._id)}>Report review</button>
            )}
          </article>
        ))}
      </section>
    </section>
  );
}
