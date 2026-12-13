/** Agency members may use the classifier; the founder may too, for testing (nothing is saved). */
export function canClassifyIncomingMail(isAgencyMember: boolean, isFounder: boolean) {
  return isAgencyMember || isFounder;
}
