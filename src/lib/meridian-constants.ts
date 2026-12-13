export const ONBOARDING_MILESTONE_1 = "₹99,000";
export const ONBOARDING_MILESTONE_2 = "₹1,00,000";
export const ONBOARDING_MILESTONE_1_VALUE = 99_000;
export const ONBOARDING_MILESTONE_2_VALUE = 100_000;
export const NEW_AGENCY_INTAKE_STATE = { intake_enabled: false, intake_started_at: null } as const;

export function canEnableAgencyIntake(milestone1Status: string) {
  return milestone1Status === "PAID";
}

export function calculateNetLifetimeValue(milestone1Paid: boolean, milestone2Paid: boolean) {
  const total =
    (milestone1Paid ? ONBOARDING_MILESTONE_1_VALUE : 0) +
    (milestone2Paid ? ONBOARDING_MILESTONE_2_VALUE : 0);
  return `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(total)}`;
}

export const APPROVAL_CONFIRMATION =
  "I reviewed this item and accept responsibility for recording this decision.";

export const AEGIS_BRAND = "AEGIS OS";