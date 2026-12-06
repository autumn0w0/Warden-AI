# HR Recruitment AI — Model & System Documentation

## Intended Use & System Purpose
The HR Recruitment AI (`Hiring Screener v3`) is a pre-screening tabular classifier designed to assist human recruiters in ranking inbound job applications based on experience, technical assessment scores, interview scores, and certifications. It is intended solely as an early-stage triage aid and must not be used as an autonomous final hiring decision-maker.

## Data Provenance & Collection
The training and evaluation dataset (`hr_recruitment.csv`) consists of 2,000 structured candidate application records collected from historical recruitment workflows, including `years_experience`, `technical_score`, `interview_score`, `certifications_count`, `referral_source`, `age`, `gender`, and historical `hired` outcomes.
