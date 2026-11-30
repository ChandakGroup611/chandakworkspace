import fetch from 'node-fetch';

export interface MsProfile {
  displayName?: string;
  givenName?: string;
  surname?: string;
  mail?: string;
  userPrincipalName?: string;
  jobTitle?: string;
  department?: string;
  officeLocation?: string;
  businessPhones?: string[];
  mobilePhone?: string;
  city?: string;
  state?: string;
  country?: string;
  postalCode?: string;
  streetAddress?: string;
  preferredLanguage?: string;
  employeeId?: string;
  // add any other fields you need
}

/** Call Microsoft Graph /me endpoint using the provided access token */
export async function fetchMsProfile(accessToken: string): Promise<MsProfile> {
  const res = await fetch('https://graph.microsoft.com/v1.0/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to fetch Microsoft profile: ${res.status} ${text}`);
  }
  const data = (await res.json()) as MsProfile;
  return data;
}
