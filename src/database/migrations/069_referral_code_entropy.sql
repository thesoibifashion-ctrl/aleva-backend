ALTER TABLE profiles
  ALTER COLUMN referral_code
  SET DEFAULT upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 16));
