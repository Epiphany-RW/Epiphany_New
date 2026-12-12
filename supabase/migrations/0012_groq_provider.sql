-- Allow Groq as the scraper's AI provider and make it the default (the team's key is a Groq key).
alter table public.scrape_settings drop constraint if exists scrape_settings_provider_check;
alter table public.scrape_settings add constraint scrape_settings_provider_check check (provider in ('xai', 'groq', 'anthropic'));
alter table public.scrape_settings alter column provider set default 'groq';
alter table public.scrape_settings alter column model set default 'openai/gpt-oss-120b';
update public.scrape_settings set provider = 'groq', model = 'openai/gpt-oss-120b' where id = 1 and provider = 'xai';
