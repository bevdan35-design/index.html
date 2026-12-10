/* Quire online account settings.
   Leave both blank and Quire works exactly as before: everything stays in
   this browser and the account card stays hidden.
   To turn accounts on, paste two values from Supabase
   (Project Settings > API): the Project URL and the anon public key.
   The anon key is meant to be public. The database rules only let each
   signed-in person see their own invoices. Never paste the service_role key here. */
window.QUIRE_CONFIG = {
  supabaseUrl: 'https://xsehoxmmwjraygtlldeh.supabase.co',
  supabaseAnonKey: 'sb_publishable_Q5v9Vf6MMw61MwtdlUUs3g_RzqgiTV9'
};
