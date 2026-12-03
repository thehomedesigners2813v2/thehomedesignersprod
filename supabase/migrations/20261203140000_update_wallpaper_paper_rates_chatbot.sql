-- Keep chatbot knowledge in sync with wallpaper paper rates:
-- Standard ₹120, Luxury ₹160, Premium ₹200 per sq ft (installation included).

UPDATE public.chatbot_knowledge
SET answer = REPLACE(
  REPLACE(
    REPLACE(answer, 'Standard ₹160', 'Standard ₹120'),
    'Luxury ₹190',
    'Luxury ₹160'
  ),
  'Premium ₹220',
  'Premium ₹200'
)
WHERE answer LIKE '%Standard ₹160%'
   OR answer LIKE '%Luxury ₹190%'
   OR answer LIKE '%Premium ₹220%';
