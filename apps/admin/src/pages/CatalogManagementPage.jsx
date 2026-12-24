import { useCallback, useEffect, useMemo, useState } from "react";
import { apiClient } from "../apiClient.js";

const questionTypes = [
  ["text", "Text"],
  ["number", "Number"],
  ["single_selection", "Single selection"],
  ["multiple_selection", "Multiple selection"],
  ["yes_no", "Yes / No"],
  ["file_upload", "Photo upload"],
];

function messageFrom(error, fallback) {
  return error.response?.data?.message ?? fallback;
}

function minorUnits(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error("Enter a valid non-negative price.");
  return Math.round(parsed * 100);
}

function percentBps(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) throw new Error("Percentages must be between 0 and 100.");
  return Math.round(parsed * 100);
}

function parseJsonArray(value, label) {
  let parsed;
  try {
    parsed = JSON.parse(value || "[]");
  } catch {
    throw new Error(`${label} must be valid JSON.`);
  }
  if (!Array.isArray(parsed)) throw new Error(`${label} must be a JSON array.`);
  return parsed;
}

function Field({ label, children, ...props }) {
  return <label className="auth-field"><span>{label}</span>{children ?? <input {...props} />}</label>;
}

function SectionCard({ eyebrow, title, children }) {
  return (
    <section className="profile-panel catalog-admin-section">
      <p className="eyebrow">{eyebrow}</p>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const emptyPricing = {
  pricingModel: "fixed",
  baseAmount: "0",
  hourlyRate: "",
  quantityQuestionKey: "",
  unitAmount: "",
  propertySizeQuestionKey: "",
  sizeBands: "[]",
  minimumCharge: "0",
  quantityDiscounts: "[]",
  commission: "15",
  tax: "0",
  fees: "[]",
};

const emptyQuestion = {
  key: "",
  label: "",
  description: "",
  type: "text",
  required: false,
  options: "",
  min: "",
  max: "",
  minLength: "",
  maxLength: "",
  maxFiles: "5",
  sortOrder: "0",
};

export default function CatalogManagementPage() {
  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [serviceData, setServiceData] = useState(null);
  const [areas, setAreas] = useState([]);
  const [areaText, setAreaText] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [categoryForm, setCategoryForm] = useState({ name: "", slug: "", description: "" });
  const [categoryEdit, setCategoryEdit] = useState(null);
  const [newService, setNewService] = useState({ category: "", name: "", slug: "", description: "", estimatedDurationMinutes: 60, requiredQualificationsText: "", requiresInsurance: false });
  const [serviceEdit, setServiceEdit] = useState(null);
  const [serviceImage, setServiceImage] = useState(null);
  const [categoryImage, setCategoryImage] = useState(null);
  const [questionForm, setQuestionForm] = useState(emptyQuestion);
  const [pricingForm, setPricingForm] = useState(emptyPricing);
  const [addonForm, setAddonForm] = useState({ name: "", description: "", pricingType: "fixed", unitAmount: "", maxQuantity: "1" });

  const selectedService = useMemo(
    () => services.find((service) => service._id === selectedServiceId) ?? null,
    [selectedServiceId, services],
  );

  const loadCatalog = useCallback(async () => {
    setError("");
    try {
      const [categoryResponse, serviceResponse] = await Promise.all([
        apiClient.get("/admin/catalog/categories?page=1&limit=100&includeInactive=true"),
        apiClient.get("/admin/catalog/services?page=1&limit=100&includeInactive=true"),
      ]);
      const nextCategories = categoryResponse.data.data.items;
      const nextServices = serviceResponse.data.data.items;
      setCategories(nextCategories);
      setServices(nextServices);
      if (!newService.category && nextCategories[0]) {
        setNewService((current) => ({ ...current, category: nextCategories[0]._id }));
      }
      if (!selectedServiceId && nextServices[0]) setSelectedServiceId(nextServices[0]._id);
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not load catalog data."));
    }
  }, [newService.category, selectedServiceId]);

  const loadSelectedService = useCallback(async () => {
    if (!selectedServiceId) {
      setServiceData(null);
      return;
    }
    setError("");
    try {
      const service = services.find((item) => item._id === selectedServiceId);
      if (service) {
        setServiceEdit({
          name: service.name,
          slug: service.slug,
          description: service.description ?? "",
          category: service.category?._id ?? "",
          estimatedDurationMinutes: service.estimatedDurationMinutes,
          requiredQualificationsText: (service.requiredQualifications ?? []).join(", "),
          requiresInsurance: Boolean(service.requiresInsurance),
          imageUrl: service.imageUrl ?? "",
        });
      }
      const [questions, addons, pricing, serviceAreas] = await Promise.all([
        apiClient.get(`/admin/catalog/services/${selectedServiceId}/questions`),
        apiClient.get(`/admin/catalog/services/${selectedServiceId}/addons`),
        apiClient.get(`/admin/catalog/services/${selectedServiceId}/pricing`),
        apiClient.get(`/admin/catalog/services/${selectedServiceId}/areas`),
      ]);
      setServiceData({
        questions: questions.data.data.items,
        addons: addons.data.data.items,
        pricing: pricing.data.data.rule,
      });
      const currentAreas = serviceAreas.data.data.areas;
      setAreas(currentAreas);
      setAreaText(currentAreas.map((area) => area.postcode).join(", "));
      if (pricing.data.data.rule) {
        const rule = pricing.data.data.rule;
        setPricingForm({
          pricingModel: rule.pricingModel,
          baseAmount: (rule.baseAmount / 100).toFixed(2),
          hourlyRate: rule.hourlyRate === undefined ? "" : (rule.hourlyRate / 100).toFixed(2),
          quantityQuestionKey: rule.quantityQuestionKey ?? "",
          unitAmount: rule.unitAmount === undefined ? "" : (rule.unitAmount / 100).toFixed(2),
          propertySizeQuestionKey: rule.propertySizeQuestionKey ?? "",
          sizeBands: JSON.stringify(rule.sizeBands, null, 2),
          minimumCharge: (rule.minimumCharge / 100).toFixed(2),
          quantityDiscounts: JSON.stringify(rule.quantityDiscounts, null, 2),
          commission: (rule.commissionBps / 100).toString(),
          tax: (rule.taxBps / 100).toString(),
          fees: JSON.stringify(rule.fees.map((fee) => ({ ...fee, amount: (fee.amount / 100).toFixed(2) })), null, 2),
        });
      } else {
        setPricingForm(emptyPricing);
      }
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not load this service configuration."));
    }
  }, [selectedServiceId, services]);

  useEffect(() => { void loadCatalog(); }, [loadCatalog]);
  useEffect(() => { void loadSelectedService(); }, [loadSelectedService]);

  const runAction = async (action, successMessage) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      if (successMessage) setNotice(successMessage);
      await loadCatalog();
      if (selectedServiceId) await loadSelectedService();
    } catch (requestError) {
      setError(messageFrom(requestError, requestError.message ?? "Catalog update failed."));
    } finally {
      setBusy(false);
    }
  };

  const uploadImage = async (file, endpoint) => {
    if (!file) return null;
    const formData = new FormData();
    formData.append("image", file);
    const { data } = await apiClient.post(endpoint, formData);
    return data.data.file.imageUrl;
  };

  const createCategory = (event) => {
    event.preventDefault();
    runAction(async () => {
      const imageUrl = await uploadImage(categoryImage, "/admin/catalog/uploads/service-image");
      await apiClient.post("/admin/catalog/categories", {
        ...categoryForm,
        ...(imageUrl ? { imageUrl } : {}),
      });
      setCategoryForm({ name: "", slug: "", description: "" });
      setCategoryImage(null);
      event.target.reset();
    }, "Category created.");
  };

  const saveCategory = (event) => {
    event.preventDefault();
    if (!categoryEdit) return;
    runAction(
      async () => {
        const imageUrl = await uploadImage(categoryImage, "/admin/catalog/uploads/service-image");
        await apiClient.patch(`/admin/catalog/categories/${categoryEdit._id}`, {
          name: categoryEdit.name,
          slug: categoryEdit.slug,
          description: categoryEdit.description,
          ...(imageUrl ? { imageUrl } : {}),
        });
        setCategoryEdit(null);
        setCategoryImage(null);
      },
      "Category updated.",
    );
  };

  const createService = (event) => {
    event.preventDefault();
    runAction(async () => {
      const imageUrl = await uploadImage(serviceImage, "/admin/catalog/uploads/service-image");
      const { requiredQualificationsText, ...servicePayload } = newService;
      const { data } = await apiClient.post("/admin/catalog/services", {
        ...servicePayload,
        estimatedDurationMinutes: Number(newService.estimatedDurationMinutes),
        requiredQualifications: requiredQualificationsText.split(",").map((item) => item.trim()).filter(Boolean),
        ...(imageUrl ? { imageUrl } : {}),
      });
      setSelectedServiceId(data.data.service._id);
      setNewService((current) => ({ ...current, name: "", slug: "", description: "" }));
      setServiceImage(null);
      event.target.reset();
    }, "Service created. Configure its questions, pricing and service areas before publishing.");
  };

  const saveService = (event) => {
    event.preventDefault();
    if (!serviceEdit || !selectedServiceId) return;
    runAction(async () => {
      const imageUrl = await uploadImage(serviceImage, "/admin/catalog/uploads/service-image");
      const { requiredQualificationsText, ...servicePayload } = serviceEdit;
      await apiClient.patch(`/admin/catalog/services/${selectedServiceId}`, {
        ...servicePayload,
        estimatedDurationMinutes: Number(serviceEdit.estimatedDurationMinutes),
        requiredQualifications: requiredQualificationsText.split(",").map((item) => item.trim()).filter(Boolean),
        ...(imageUrl ? { imageUrl } : {}),
      });
      setServiceImage(null);
    }, "Service details updated.");
  };

  const toggleService = () => {
    if (!selectedService) return;
    runAction(
      () => apiClient.patch(`/admin/catalog/services/${selectedServiceId}`, { isActive: !selectedService.isActive }),
      selectedService.isActive ? "Service unpublished." : "Service published.",
    );
  };

  const toggleCategory = (category) => {
    runAction(
      () => apiClient.patch(`/admin/catalog/categories/${category._id}`, { isActive: !category.isActive }),
      category.isActive ? "Category hidden." : "Category published.",
    );
  };

  const createQuestion = (event) => {
    event.preventDefault();
    if (!selectedServiceId) return;
    runAction(async () => {
      const options = questionForm.options.split(",").map((item) => item.trim()).filter(Boolean);
      await apiClient.post(`/admin/catalog/services/${selectedServiceId}/questions`, {
        key: questionForm.key,
        label: questionForm.label,
        description: questionForm.description,
        type: questionForm.type,
        required: questionForm.required,
        ...(options.length ? { options } : {}),
        ...(questionForm.min !== "" ? { min: Number(questionForm.min) } : {}),
        ...(questionForm.max !== "" ? { max: Number(questionForm.max) } : {}),
        ...(questionForm.minLength !== "" ? { minLength: Number(questionForm.minLength) } : {}),
        ...(questionForm.maxLength !== "" ? { maxLength: Number(questionForm.maxLength) } : {}),
        ...(questionForm.type === "file_upload" ? { maxFiles: Number(questionForm.maxFiles) } : {}),
        sortOrder: Number(questionForm.sortOrder),
      });
      setQuestionForm(emptyQuestion);
      event.target.reset();
    }, "Question added.");
  };

  const saveQuestion = (questionId, edit) => {
    runAction(async () => {
      await apiClient.patch(`/admin/catalog/services/${selectedServiceId}/questions/${questionId}`, {
        key: edit.key,
        label: edit.label,
        description: edit.description,
        type: edit.type,
        required: edit.required,
        options: edit.options.split(",").map((item) => item.trim()).filter(Boolean),
        min: edit.min === "" ? undefined : Number(edit.min),
        max: edit.max === "" ? undefined : Number(edit.max),
        minLength: edit.minLength === "" ? undefined : Number(edit.minLength),
        maxLength: edit.maxLength === "" ? undefined : Number(edit.maxLength),
        isActive: edit.isActive,
        maxFiles: Number(edit.maxFiles || 5),
        sortOrder: Number(edit.sortOrder || 0),
      });
    }, "Question updated.");
  };

  const removeQuestion = (questionId) => {
    runAction(
      () => apiClient.delete(`/admin/catalog/services/${selectedServiceId}/questions/${questionId}`),
      "Question deleted.",
    );
  };

  const savePricing = (event) => {
    event.preventDefault();
    runAction(async () => {
      const rule = {
        pricingModel: pricingForm.pricingModel,
        baseAmount: minorUnits(pricingForm.baseAmount),
        minimumCharge: minorUnits(pricingForm.minimumCharge),
        commissionBps: percentBps(pricingForm.commission),
        taxBps: percentBps(pricingForm.tax),
        sizeBands: parseJsonArray(pricingForm.sizeBands, "Property-size bands").map((band) => ({
          ...band,
          amount: minorUnits(band.amount),
        })),
        quantityDiscounts: parseJsonArray(pricingForm.quantityDiscounts, "Quantity discounts"),
        fees: parseJsonArray(pricingForm.fees, "Fees").map((fee) => ({
          ...fee,
          amount: fee.type === "fixed" ? minorUnits(fee.amount) : percentBps(fee.amount),
        })),
        ...(pricingForm.hourlyRate !== "" ? { hourlyRate: minorUnits(pricingForm.hourlyRate) } : {}),
        ...(pricingForm.quantityQuestionKey ? { quantityQuestionKey: pricingForm.quantityQuestionKey.trim() } : {}),
        ...(pricingForm.unitAmount !== "" ? { unitAmount: minorUnits(pricingForm.unitAmount) } : {}),
        ...(pricingForm.propertySizeQuestionKey ? { propertySizeQuestionKey: pricingForm.propertySizeQuestionKey.trim() } : {}),
      };
      await apiClient.put(`/admin/catalog/services/${selectedServiceId}/pricing`, rule);
    }, "A new immutable pricing-rule version is active.");
  };

  const createAddon = (event) => {
    event.preventDefault();
    runAction(async () => {
      await apiClient.post(`/admin/catalog/services/${selectedServiceId}/addons`, {
        ...addonForm,
        unitAmount: minorUnits(addonForm.unitAmount),
        maxQuantity: Number(addonForm.maxQuantity),
      });
      setAddonForm({ name: "", description: "", pricingType: "fixed", unitAmount: "", maxQuantity: "1" });
      event.target.reset();
    }, "Add-on created.");
  };

  const removeAddon = (addonId) => {
    runAction(
      () => apiClient.delete(`/admin/catalog/services/${selectedServiceId}/addons/${addonId}`),
      "Add-on removed.",
    );
  };

  const saveAreas = (event) => {
    event.preventDefault();
    const postcodes = areaText.split(/[\s,;]+/).map((value) => value.trim()).filter(Boolean);
    runAction(
      () => apiClient.put(`/admin/catalog/services/${selectedServiceId}/areas`, {
        areas: postcodes.map((postcode) => ({ postcode, isActive: true })),
      }),
      "Supported postcodes updated.",
    );
  };

  return (
    <section className="user-management catalog-management">
      <div className="profile-heading">
        <p className="eyebrow">MARKETPLACE CONFIGURATION</p>
        <h1 className="section-title">Service catalog</h1>
        <p className="muted">Manage categories, service questions, pricing and coverage without changing application code.</p>
      </div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {notice && <p className="form-message form-success" role="status">{notice}</p>}
      {busy && <p className="catalog-busy" role="status">Saving catalog changes…</p>}

      <div className="catalog-admin-grid">
        <div className="catalog-admin-column">
          <SectionCard eyebrow="CUSTOMER HOMEPAGE" title="Service categories">
            <div className="catalog-admin-list">
              {categories.map((category) => (
                <article className="catalog-admin-row" key={category._id}>
                  <div><strong>{category.name}</strong><small>{category.slug} · {category.isActive ? "Published" : "Hidden"}</small></div>
                  <div className="catalog-row-actions">
                    <button className="text-button" type="button" onClick={() => setCategoryEdit({ ...category })}>Edit</button>
                    <button className="text-button" type="button" onClick={() => toggleCategory(category)}>{category.isActive ? "Hide" : "Publish"}</button>
                  </div>
                </article>
              ))}
            </div>
            {categoryEdit ? (
              <form className="auth-form catalog-form" onSubmit={saveCategory}>
                <h3>Edit category</h3>
                <Field label="Name" value={categoryEdit.name} onChange={(event) => setCategoryEdit({ ...categoryEdit, name: event.target.value })} required />
                <Field label="Slug" value={categoryEdit.slug} onChange={(event) => setCategoryEdit({ ...categoryEdit, slug: event.target.value })} required />
                <Field label="Description"><textarea rows="2" value={categoryEdit.description} onChange={(event) => setCategoryEdit({ ...categoryEdit, description: event.target.value })} /></Field>
                <Field label="Category image (optional)"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setCategoryImage(event.target.files?.[0] ?? null)} /></Field>
                <div className="catalog-row-actions"><button className="button button-primary" disabled={busy}>Save category</button><button type="button" className="text-button" onClick={() => setCategoryEdit(null)}>Cancel</button></div>
              </form>
            ) : (
              <form className="auth-form catalog-form" onSubmit={createCategory}>
                <h3>Create category</h3>
                <Field label="Name" value={categoryForm.name} onChange={(event) => setCategoryForm({ ...categoryForm, name: event.target.value })} required />
                <Field label="Slug" value={categoryForm.slug} onChange={(event) => setCategoryForm({ ...categoryForm, slug: event.target.value })} required />
                <Field label="Description"><textarea rows="2" value={categoryForm.description} onChange={(event) => setCategoryForm({ ...categoryForm, description: event.target.value })} /></Field>
                <Field label="Category image (optional)"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setCategoryImage(event.target.files?.[0] ?? null)} /></Field>
                <button className="button button-primary" disabled={busy}>Create category</button>
              </form>
            )}
          </SectionCard>

          <SectionCard eyebrow="SERVICE DIRECTORY" title="Create a service">
            <form className="auth-form catalog-form" onSubmit={createService}>
              <Field label="Category">
                <select value={newService.category} required onChange={(event) => setNewService({ ...newService, category: event.target.value })}>
                  <option value="">Select category</option>
                  {categories.map((category) => <option value={category._id} key={category._id}>{category.name}</option>)}
                </select>
              </Field>
              <Field label="Service name" value={newService.name} onChange={(event) => setNewService({ ...newService, name: event.target.value })} required />
              <Field label="URL slug" value={newService.slug} onChange={(event) => setNewService({ ...newService, slug: event.target.value })} required />
              <Field label="Description"><textarea rows="3" value={newService.description} onChange={(event) => setNewService({ ...newService, description: event.target.value })} /></Field>
              <Field label="Estimated duration (minutes)" type="number" min="1" max="1440" value={newService.estimatedDurationMinutes} onChange={(event) => setNewService({ ...newService, estimatedDurationMinutes: event.target.value })} />
              <Field label="Required qualifications (comma separated)" value={newService.requiredQualificationsText} onChange={(event) => setNewService({ ...newService, requiredQualificationsText: event.target.value })} />
              <label className="checkbox-field"><input type="checkbox" checked={newService.requiresInsurance} onChange={(event) => setNewService({ ...newService, requiresInsurance: event.target.checked })} />Require current, approved insurance</label>
              <Field label="Service image (optional)"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setServiceImage(event.target.files?.[0] ?? null)} /></Field>
              <button className="button button-primary" disabled={busy || categories.length === 0}>Create unpublished service</button>
            </form>
          </SectionCard>
        </div>

        <div className="catalog-admin-column">
          <SectionCard eyebrow="SERVICE CONFIGURATION" title="Select a service">
            <Field label="Service">
              <select value={selectedServiceId} onChange={(event) => setSelectedServiceId(event.target.value)}>
                <option value="">Choose a service</option>
                {services.map((service) => <option key={service._id} value={service._id}>{service.category?.name} · {service.name}{service.isActive ? " (published)" : ""}</option>)}
              </select>
            </Field>
            {!services.length && <p className="muted">Create a service to configure its questions, price and area.</p>}
          </SectionCard>

          {selectedService && serviceEdit && (
            <>
              <SectionCard eyebrow="PUBLISHING" title={selectedService.name}>
                <div className="catalog-publish-row">
                  <span className={`status-pill status-${selectedService.isActive ? "active" : "pending"}`}>{selectedService.isActive ? "Published" : "Unpublished"}</span>
                  <button className="button button-primary" type="button" onClick={toggleService} disabled={busy}>
                    {selectedService.isActive ? "Unpublish service" : "Publish service"}
                  </button>
                </div>
                <p className="muted">Publishing requires an active category, active pricing and at least one supported postcode.</p>
                <form className="auth-form catalog-form" onSubmit={saveService}>
                  <Field label="Name" value={serviceEdit.name} onChange={(event) => setServiceEdit({ ...serviceEdit, name: event.target.value })} required />
                  <Field label="Slug" value={serviceEdit.slug} onChange={(event) => setServiceEdit({ ...serviceEdit, slug: event.target.value })} required />
                  <Field label="Category">
                    <select value={serviceEdit.category} onChange={(event) => setServiceEdit({ ...serviceEdit, category: event.target.value })}>
                      {categories.map((category) => <option value={category._id} key={category._id}>{category.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Description"><textarea rows="2" value={serviceEdit.description} onChange={(event) => setServiceEdit({ ...serviceEdit, description: event.target.value })} /></Field>
                  <Field label="Estimated duration (minutes)" type="number" min="1" max="1440" value={serviceEdit.estimatedDurationMinutes} onChange={(event) => setServiceEdit({ ...serviceEdit, estimatedDurationMinutes: event.target.value })} />
                  <Field label="Required qualifications (comma separated)" value={serviceEdit.requiredQualificationsText} onChange={(event) => setServiceEdit({ ...serviceEdit, requiredQualificationsText: event.target.value })} />
                  <label className="checkbox-field"><input type="checkbox" checked={serviceEdit.requiresInsurance} onChange={(event) => setServiceEdit({ ...serviceEdit, requiresInsurance: event.target.checked })} />Require current, approved insurance</label>
                  <Field label="Replace service image (optional)"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setServiceImage(event.target.files?.[0] ?? null)} /></Field>
                  <button className="button button-primary" disabled={busy}>Save service details</button>
                </form>
              </SectionCard>

              {serviceData && (
                <>
                  <SectionCard eyebrow="DYNAMIC BOOKING FORM" title="Questions">
                    <div className="question-admin-list">
                      {serviceData.questions.map((question) => <QuestionEditor key={question._id} question={question} onSave={(edit) => saveQuestion(question._id, edit)} onDelete={() => removeQuestion(question._id)} busy={busy} />)}
                    </div>
                    <form className="auth-form catalog-form" onSubmit={createQuestion}>
                      <h3>Add a question</h3>
                      <div className="form-row">
                        <Field label="Key" value={questionForm.key} onChange={(event) => setQuestionForm({ ...questionForm, key: event.target.value })} required />
                        <Field label="Question label" value={questionForm.label} onChange={(event) => setQuestionForm({ ...questionForm, label: event.target.value })} required />
                      </div>
                      <Field label="Type">
                        <select value={questionForm.type} onChange={(event) => setQuestionForm({ ...questionForm, type: event.target.value })}>
                          {questionTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </Field>
                      {["single_selection", "multiple_selection"].includes(questionForm.type) && <Field label="Options (comma separated)" value={questionForm.options} onChange={(event) => setQuestionForm({ ...questionForm, options: event.target.value })} required />}
                      {questionForm.type === "number" && <div className="form-row"><Field label="Minimum" type="number" value={questionForm.min} onChange={(event) => setQuestionForm({ ...questionForm, min: event.target.value })} /><Field label="Maximum" type="number" value={questionForm.max} onChange={(event) => setQuestionForm({ ...questionForm, max: event.target.value })} /></div>}
                      <Field label="Description (optional)" value={questionForm.description} onChange={(event) => setQuestionForm({ ...questionForm, description: event.target.value })} />
                      <label className="checkbox-field"><input type="checkbox" checked={questionForm.required} onChange={(event) => setQuestionForm({ ...questionForm, required: event.target.checked })} /> Required question</label>
                      <button className="button button-primary" disabled={busy}>Add question</button>
                    </form>
                  </SectionCard>

                  <SectionCard eyebrow={`PRICING · VERSION ${serviceData.pricing?.version ?? "NOT SET"}`} title="Pricing rules">
                    <p className="muted">Prices are configured in GBP. The API calculates every customer estimate from the active rule.</p>
                    <form className="auth-form catalog-form" onSubmit={savePricing}>
                      <Field label="Pricing model">
                        <select value={pricingForm.pricingModel} onChange={(event) => setPricingForm({ ...pricingForm, pricingModel: event.target.value })}>
                          <option value="fixed">Fixed</option><option value="hourly">Hourly</option><option value="quote">Quote-based</option>
                        </select>
                      </Field>
                      <div className="form-row"><Field label="Base charge (£)" type="number" min="0" step="0.01" value={pricingForm.baseAmount} onChange={(event) => setPricingForm({ ...pricingForm, baseAmount: event.target.value })} /><Field label="Minimum charge (£)" type="number" min="0" step="0.01" value={pricingForm.minimumCharge} onChange={(event) => setPricingForm({ ...pricingForm, minimumCharge: event.target.value })} /></div>
                      {pricingForm.pricingModel === "hourly" && <Field label="Hourly rate (£)" type="number" min="0" step="0.01" value={pricingForm.hourlyRate} onChange={(event) => setPricingForm({ ...pricingForm, hourlyRate: event.target.value })} required />}
                      <div className="form-row">
                        <Field label="Quantity question key" value={pricingForm.quantityQuestionKey} onChange={(event) => setPricingForm({ ...pricingForm, quantityQuestionKey: event.target.value })} />
                        <Field label="Unit price (£)" type="number" min="0" step="0.01" value={pricingForm.unitAmount} onChange={(event) => setPricingForm({ ...pricingForm, unitAmount: event.target.value })} />
                      </div>
                      <Field label="Property-size question key" value={pricingForm.propertySizeQuestionKey} onChange={(event) => setPricingForm({ ...pricingForm, propertySizeQuestionKey: event.target.value })} />
                      <Field label="Property size bands (JSON, amounts in £)">
                        <textarea rows="4" value={pricingForm.sizeBands} onChange={(event) => setPricingForm({ ...pricingForm, sizeBands: event.target.value })} placeholder='[{"max":50,"amount":25,"label":"Small"},{"amount":50,"label":"Large"}]' />
                      </Field>
                      <Field label="Quantity discount tiers (JSON, discountBps)">
                        <textarea rows="3" value={pricingForm.quantityDiscounts} onChange={(event) => setPricingForm({ ...pricingForm, quantityDiscounts: event.target.value })} placeholder='[{"minQuantity":3,"discountBps":1000}]' />
                      </Field>
                      <div className="form-row">
                        <Field label="Commission (%)" type="number" min="0" max="100" step="0.01" value={pricingForm.commission} onChange={(event) => setPricingForm({ ...pricingForm, commission: event.target.value })} />
                        <Field label="Tax (%)" type="number" min="0" max="100" step="0.01" value={pricingForm.tax} onChange={(event) => setPricingForm({ ...pricingForm, tax: event.target.value })} />
                      </div>
                      <Field label="Optional fees (JSON; fixed amounts in £, percentage amount in %)">
                        <textarea rows="3" value={pricingForm.fees} onChange={(event) => setPricingForm({ ...pricingForm, fees: event.target.value })} placeholder='[{"name":"Booking fee","type":"fixed","amount":2.5,"taxable":false}]' />
                      </Field>
                      <button className="button button-primary" disabled={busy}>Save new pricing version</button>
                    </form>
                  </SectionCard>

                  <SectionCard eyebrow="CUSTOMER EXTRAS" title="Add-ons">
                    <div className="catalog-admin-list">
                      {serviceData.addons.map((addon) => (
                        <article className="catalog-admin-row" key={addon._id}>
                          <div><strong>{addon.name}</strong><small>£{(addon.unitAmount / 100).toFixed(2)} · {addon.pricingType}{addon.isActive ? "" : " · Hidden"}</small></div>
                          <button className="text-button danger-text" type="button" onClick={() => removeAddon(addon._id)}>Remove</button>
                        </article>
                      ))}
                    </div>
                    <form className="auth-form catalog-form" onSubmit={createAddon}>
                      <h3>Add an extra</h3>
                      <Field label="Name" value={addonForm.name} onChange={(event) => setAddonForm({ ...addonForm, name: event.target.value })} required />
                      <Field label="Description" value={addonForm.description} onChange={(event) => setAddonForm({ ...addonForm, description: event.target.value })} />
                      <div className="form-row">
                        <Field label="Pricing type"><select value={addonForm.pricingType} onChange={(event) => setAddonForm({ ...addonForm, pricingType: event.target.value, maxQuantity: event.target.value === "fixed" ? "1" : addonForm.maxQuantity })}><option value="fixed">Fixed</option><option value="quantity">Per quantity</option></select></Field>
                        <Field label="Price (£)" type="number" min="0" step="0.01" value={addonForm.unitAmount} onChange={(event) => setAddonForm({ ...addonForm, unitAmount: event.target.value })} required />
                      </div>
                      {addonForm.pricingType === "quantity" && <Field label="Maximum quantity" type="number" min="1" max="100" value={addonForm.maxQuantity} onChange={(event) => setAddonForm({ ...addonForm, maxQuantity: event.target.value })} />}
                      <button className="button button-primary" disabled={busy}>Create add-on</button>
                    </form>
                  </SectionCard>

                  <SectionCard eyebrow="COVERAGE" title="Supported postcodes">
                    <p className="muted">Use full UK postcodes or outward codes such as M1 and M20. Separate entries with commas.</p>
                    <form className="auth-form catalog-form" onSubmit={saveAreas}>
                      <Field label="Postcodes">
                        <textarea rows="4" value={areaText} onChange={(event) => setAreaText(event.target.value)} placeholder="M1 1AA, M2 6AW, M20" />
                      </Field>
                      <button className="button button-primary" disabled={busy}>Save coverage</button>
                    </form>
                    <p className="list-meta">{areas.length} postcode area(s) configured</p>
                  </SectionCard>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function QuestionEditor({ question, onSave, onDelete, busy }) {
  const [edit, setEdit] = useState({
    key: question.key,
    label: question.label,
    description: question.description ?? "",
    type: question.type,
    required: question.required,
    options: question.options?.join(", ") ?? "",
    min: question.min ?? "",
    max: question.max ?? "",
    minLength: question.minLength ?? "",
    maxLength: question.maxLength ?? "",
    maxFiles: question.maxFiles ?? 5,
    sortOrder: question.sortOrder ?? 0,
    isActive: question.isActive,
  });
  return (
    <form className={`question-editor ${question.isActive ? "" : "is-disabled"}`} onSubmit={(event) => { event.preventDefault(); onSave(edit); }}>
      <div className="form-row">
        <Field label="Key" value={edit.key} onChange={(event) => setEdit({ ...edit, key: event.target.value })} />
        <Field label="Label" value={edit.label} onChange={(event) => setEdit({ ...edit, label: event.target.value })} />
      </div>
      <div className="form-row">
        <Field label="Type"><select value={edit.type} onChange={(event) => setEdit({ ...edit, type: event.target.value })}>{questionTypes.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field>
        <label className="checkbox-field"><input type="checkbox" checked={edit.required} onChange={(event) => setEdit({ ...edit, required: event.target.checked })} /> Required</label>
        <label className="checkbox-field"><input type="checkbox" checked={edit.isActive} onChange={(event) => setEdit({ ...edit, isActive: event.target.checked })} /> Active</label>
      </div>
      {["single_selection", "multiple_selection"].includes(edit.type) && <Field label="Options (comma separated)" value={edit.options} onChange={(event) => setEdit({ ...edit, options: event.target.value })} />}
      <div className="catalog-row-actions">
        <button className="button button-primary" disabled={busy}>Save question</button>
        <button className="text-button danger-text" type="button" onClick={onDelete}>Delete</button>
      </div>
    </form>
  );
}
