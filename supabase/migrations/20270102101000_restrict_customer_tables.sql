begin;
-- Apply after the application serves owned account reads through its signed-session API.
revoke all on public.users, public.user_profiles, public.payments, public.otp_codes,
  public.palm_readings, public.chat_messages, public.natal_charts, public.birth_charts,
  public.birth_chart_user_links, public.leads, public.soulmate_sketches, public.birth_chart_reports,
  public.future_partner_reports, public.astrocartography_reports, public.aura_color_reports,
  public.spirit_animal_reports, public.past_life_reports, public.witch_archetype_results,
  public.daily_insights, public.horoscope_cache, public.whatsapp_messages, public.whatsapp_subscribers
from public, anon, authenticated;
commit;
