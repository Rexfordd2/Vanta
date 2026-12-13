# Vanta V2 evidence index

_Generated from `src/lib/scoring-v2/evidence.ts` by `scripts/generate-scoring-registry.mjs`. Don't edit by hand._

Sources behind the V2 scoring profiles. "Read" says whether the full text was read or only the published abstract or listing; details a listing doesn't show are marked as not recorded.

<a id="less-sheet"></a>
## less-sheet

- **Source:** Landing Error Scoring System score sheet (Padua et al.), as published by MedStar Health
- **Link:** https://www.medstarhealth.org/-/media/project/mho/medstar/services/pdf/less-landing-error-scoring-system.pdf
- **Read:** full text
- **Population:** Clinical screening tool for drop-jump landings.
- **Method:** Two video views; items 1–7 read from the side, 8–15 from the front.
- **Camera needs:** Side and front video of a 30 cm box drop jump.
- **Supports:** Knee flexion at initial contact > 30°, knee flexion displacement > 45°, trunk flexing further after contact, knee moving inside the toes (medial knee displacement).
- **Limitations:** A scoring sheet, not a validation study; items are pass/fail by eye.
- **Used by:** `core.landing-mechanics`

<a id="padua-2009"></a>
## padua-2009

- **Source:** Padua DA et al. (2009) The Landing Error Scoring System as a screening tool for ACL injury prevention. Am J Sports Med 37(10)
- **Link:** https://journals.sagepub.com/doi/10.1177/0363546509343200
- **Read:** abstract or listing only
- **Population:** Not recorded here (abstract or listing only).
- **Method:** LESS compared with 3D motion capture.
- **Camera needs:** Standard video, two views.
- **Supports:** LESS is a valid and reliable clinical assessment of jump-landing biomechanics.
- **Limitations:** Full text not read; cited from the published abstract only.
- **Used by:** `core.landing-mechanics`

<a id="onate-2010"></a>
## onate-2010

- **Source:** Onate J et al. (2010) Expert versus novice interrater reliability and criterion validity of the Landing Error Scoring System. J Sport Rehabil 19(1)
- **Link:** https://pmc.ncbi.nlm.nih.gov/articles/PMC5102003
- **Read:** full text
- **Population:** Healthy recreationally active adults.
- **Method:** LESS from 30 Hz video against 3D motion analysis; expert and novice raters.
- **Camera needs:** Consumer video at 30 Hz, side and front.
- **Supports:** Overall LESS reliability ICC 0.835; 30 Hz video is workable for the total score.
- **Limitations:** Item validity varies; knee flexion at initial contact had poor agreement (21%).
- **Used by:** `core.landing-mechanics`

<a id="smith-2012"></a>
## smith-2012

- **Source:** Smith HC et al. (2012) A prospective evaluation of the Landing Error Scoring System as a screening tool for ACL injury risk. Am J Sports Med 40(3)
- **Link:** https://pmc.ncbi.nlm.nih.gov/articles/PMC6488213
- **Read:** full text
- **Population:** High-school and college athletes followed prospectively.
- **Method:** Baseline LESS, then ACL injuries recorded.
- **Camera needs:** Standard video.
- **Supports:** Using LESS items as technique feedback rather than as an injury forecast.
- **Limitations:** LESS did not predict ACL injury in this cohort, so Vanta makes no injury-risk claim.
- **Used by:** `core.landing-mechanics`

<a id="flanagan-2008"></a>
## flanagan-2008

- **Source:** Flanagan EP et al. (2008) Reliability of the reactive strength index and time to stabilization during depth jumps. J Strength Cond Res 22(5)
- **Link:** https://pubmed.ncbi.nlm.nih.gov/18714215/
- **Read:** abstract or listing only
- **Population:** Not recorded here (abstract or listing only).
- **Method:** Test–retest on force plates.
- **Camera needs:** Force plate, not video.
- **Supports:** Not scoring time to stabilization.
- **Limitations:** Time to stabilization showed poor reliability; cited from the abstract.
- **Used by:** `core.landing-mechanics`

<a id="myer-2014-bsa"></a>
## myer-2014-bsa

- **Source:** Myer GD et al. (2014) The back squat: a proposed assessment of functional deficits and technical factors that limit performance. Strength Cond J 36(6)
- **Link:** https://pmc.ncbi.nlm.nih.gov/articles/PMC4262933
- **Read:** full text
- **Population:** Proposed for athletes generally.
- **Method:** Ten-item Back Squat Assessment (BSA) by eye.
- **Camera needs:** Front and side views.
- **Supports:** Depth: tops of the thighs at least parallel to the floor; trunk roughly parallel to the tibia.
- **Limitations:** Proposed criteria with no published validation data in the paper; depth target can be the athlete's own.
- **Used by:** `just-lift.squat-tempo-control`

<a id="wilk-2021-tempo"></a>
## wilk-2021-tempo

- **Source:** Wilk M, Zajac A, Tufano JJ (2021) The influence of movement tempo during resistance training on muscular strength and hypertrophy responses: a review. Sports Med 51
- **Link:** https://pmc.ncbi.nlm.nih.gov/articles/PMC8310485
- **Read:** full text
- **Population:** Review of resistance-training studies.
- **Method:** Narrative review of tempo prescriptions.
- **Camera needs:** Not applicable.
- **Supports:** Tempo is written as eccentric/pause/concentric/pause; no single best tempo, so the target is the athlete's or coach's own.
- **Limitations:** No universal tempo threshold exists.
- **Used by:** `just-lift.squat-tempo-control`

<a id="gonzalez-badillo-2011"></a>
## gonzalez-badillo-2011

- **Source:** González-Badillo JJ, Marques MC, Sánchez-Medina L (2011) The importance of movement velocity as a measure to control resistance training intensity. J Hum Kinet 29A
- **Link:** https://pmc.ncbi.nlm.nih.gov/articles/PMC3588891
- **Read:** full text
- **Population:** Trained men, bench press and squat.
- **Method:** Linear position transducer on the bar.
- **Camera needs:** Not camera-based.
- **Supports:** Velocity loss tracks fatigue, measured on the bar.
- **Limitations:** Needs bar velocity; Vanta has no validated bar tracker, so the velocity objective is unavailable.
- **Used by:** not cited by a profile

<a id="sanchez-medina-2011"></a>
## sanchez-medina-2011

- **Source:** Sánchez-Medina L, González-Badillo JJ (2011) Velocity loss as an indicator of neuromuscular fatigue during resistance training. Med Sci Sports Exerc 43(9)
- **Link:** https://pubmed.ncbi.nlm.nih.gov/21311352/
- **Read:** abstract or listing only
- **Population:** Resistance-trained men.
- **Method:** Linear position transducer.
- **Camera needs:** Not camera-based.
- **Supports:** Velocity loss within a set relates to fatigue.
- **Limitations:** Cited from the abstract; bar velocity required.
- **Used by:** not cited by a profile

<a id="csep-pushup"></a>
## csep-pushup

- **Source:** CSEP-PATH push-up protocol (Canadian Society for Exercise Physiology, 2019), as published by ACE
- **Link:** https://contentcdn.eacefitness.com/assets/certification/ace-answers/forms/pt/36_Push-up_Assessment_Protocol.pdf
- **Read:** full text
- **Population:** General adult fitness testing.
- **Method:** Counted push-ups to failure with form rules.
- **Camera needs:** None (tester by eye).
- **Supports:** Full elbow extension at the top, rigid trunk (straight back), chest lowered to the fist.
- **Limitations:** No cadence; form rules are pass/fail by eye.
- **Used by:** `just-lift.push-up-rhythm-test`

<a id="fitnessgram-pushup"></a>
## fitnessgram-pushup

- **Source:** FitnessGram 90° push-up test (Cooper Institute, 2007)
- **Link:** https://leesylvaniaes.pwcs.edu/userfiles/servers/server_408074/file/physical-education/fitnessgram-pushup00e3.pdf
- **Read:** full text
- **Population:** School-age youth fitness testing.
- **Method:** Push-ups to a set cadence until form breaks.
- **Camera needs:** None (tester by eye).
- **Supports:** Elbows bend to 90°, straight back, full arm extension at the top, one push-up every 3 s.
- **Limitations:** Youth test; the 3 s cadence is a test rule, not a technique requirement.
- **Used by:** `just-lift.push-up-rhythm-test`

<a id="lunge-2013"></a>
## lunge-2013

- **Source:** J Sports Med Phys Fitness (2013): biomechanical comparison of forward and lateral lunges at varying step lengths
- **Link:** https://scholars.georgiasouthern.edu/en/publications/biomechanical-comparison-of-forward-and-lateral-lunges-at-varying/
- **Read:** abstract or listing only
- **Population:** Not recorded here (abstract or listing only).
- **Method:** Motion capture and force plates.
- **Camera needs:** Laboratory.
- **Supports:** Joint demands change with step length and direction, so there is no single correct lunge.
- **Limitations:** No technique thresholds; Vanta reports lunge measurements without a grade.
- **Used by:** `just-lift.lunge-flow-challenge`

<a id="nsca-carries"></a>
## nsca-carries

- **Source:** Taylor JB, Reed J. Increase hip and trunk stability with loaded carries. NSCA Coach 7(3)
- **Link:** https://www.nsca.com/contentassets/927868f8d4bb45f2ac4429631d558d83/coach-7.3.6-increase-hip-and-trunk-stability-with-loaded-carries-for-injury-prevention-rehabilitation-and-performance.pdf
- **Read:** full text
- **Population:** Coaching guidance.
- **Method:** Expert recommendation.
- **Camera needs:** None.
- **Supports:** Keep the torso upright with no lateral lean during carries.
- **Limitations:** Guidance, no numeric threshold.
- **Used by:** `apoc.carry-the-wounded`

<a id="holmstrup-2018"></a>
## holmstrup-2018

- **Source:** Holmstrup ME et al. (2018), Sports 6(4): study of a loaded suitcase-carry test
- **Link:** https://pmc.ncbi.nlm.nih.gov/articles/PMC6315369
- **Read:** full text
- **Population:** Healthy young adults.
- **Method:** Carry test stopped when lateral trunk flexion reached 8° or more.
- **Camera needs:** Observer with a goniometer reference.
- **Supports:** An 8° lateral lean as a conservative stop rule.
- **Limitations:** A study stopping rule, not a validated performance threshold.
- **Used by:** `apoc.carry-the-wounded`

<a id="mcgill-2009"></a>
## mcgill-2009

- **Source:** McGill SM et al. (2009) Comparison of different strongman events: trunk muscle activation and lumbar spine motion, load, and stiffness. J Strength Cond Res 23(4)
- **Link:** https://pubmed.ncbi.nlm.nih.gov/19528856/
- **Read:** abstract or listing only
- **Population:** Strongman athletes.
- **Method:** EMG and spine motion during carries.
- **Camera needs:** Laboratory.
- **Supports:** Carries challenge lateral trunk stability.
- **Limitations:** Cited from the abstract; no technique threshold.
- **Used by:** `apoc.carry-the-wounded`

<a id="nagahara-2014"></a>
## nagahara-2014

- **Source:** Nagahara R et al. (2014) Kinematics of transition during human accelerated sprinting. Biol Open 3(8)
- **Link:** https://pmc.ncbi.nlm.nih.gov/articles/PMC4133722
- **Read:** full text
- **Population:** Trained male sprinters.
- **Method:** 250 Hz motion capture over 50 m.
- **Camera needs:** High-speed motion capture.
- **Supports:** Forward trunk lean at the start that rises over the first steps; contact time and step frequency change step by step.
- **Limitations:** Describes elite sprinters; gives no pass/fail values, so sprint is reported, not graded.
- **Used by:** `core.first-step-acceleration`, `core.sprint-mechanics`, `apoc.escape-the-collapse`, `apoc.supply-run`, `trial.first-step-explosion`

<a id="pueo-2022"></a>
## pueo-2022

- **Source:** Pueo B et al. (2022), Biology of Sport: jump height from smartphone video at different frame rates
- **Link:** https://pmc.ncbi.nlm.nih.gov/articles/PMC10108745/
- **Read:** full text
- **Population:** Physically active adults.
- **Method:** Flight time from smartphone video vs force platform.
- **Camera needs:** Smartphone at 30–240 Hz.
- **Supports:** Flight-time jump height needs about 240 Hz; error at 120 Hz and below is substantial.
- **Limitations:** Lab setup; Vanta never ranks jump height from 30–60 Hz video.
- **Used by:** `core.jump-takeoff`, `just-lift.explosive-jump-timing`, `trial.vertical-power`

<a id="nimphius-2016"></a>
## nimphius-2016

- **Source:** Nimphius S et al. (2016) Change of direction deficit: a more isolated measure of change of direction performance. J Strength Cond Res 30(11)
- **Link:** https://ro.ecu.edu.au/ecuworkspost2013/2635
- **Read:** abstract or listing only
- **Population:** Cricket players.
- **Method:** Timing gates.
- **Camera needs:** Timing gates, not video.
- **Supports:** Change-of-direction deficit = 505 time − 10 m sprint time; turning ability needs gate timing.
- **Limitations:** Needs timing gates; Vanta reports turn times from video as estimates only.
- **Used by:** `apoc.outrun-the-horde`, `trial.reactive-agility`

<a id="dossantos-2019"></a>
## dossantos-2019

- **Source:** Dos'Santos T et al. (2019), Strength and Conditioning Journal: review of change-of-direction mechanics
- **Link:** https://e-space.mmu.ac.uk/626016
- **Read:** abstract or listing only
- **Population:** Review.
- **Method:** Narrative review.
- **Camera needs:** Laboratory studies.
- **Supports:** The penultimate foot contact matters for deceleration before a turn.
- **Limitations:** No thresholds usable from phone video.
- **Used by:** `apoc.outrun-the-horde`, `trial.deceleration-control`, `trial.reactive-agility`

<a id="sprint-start-2021"></a>
## sprint-start-2021

- **Source:** Sprint start regulation in athletics: a critical review (2021), Sports Med
- **Link:** https://pure.ul.ie/en/publications/sprint-start-regulation-in-athletics-a-critical-review/
- **Read:** abstract or listing only
- **Population:** Review.
- **Method:** Narrative review of false-start rules.
- **Camera needs:** Start blocks with force sensors.
- **Supports:** Keeping React's own false-start rule as a game rule.
- **Limitations:** The 100 ms false-start threshold has no published evidence base.
- **Used by:** `arena.react`

<a id="repp-su-2013"></a>
## repp-su-2013

- **Source:** Repp BH, Su Y-H (2013) Sensorimotor synchronization: a review of recent research (2006–2012). Psychon Bull Rev 20
- **Link:** https://link.springer.com/article/10.3758/s13423-012-0371-2
- **Read:** abstract or listing only
- **Population:** Review of tapping studies.
- **Method:** Finger tapping to a metronome.
- **Camera needs:** Not camera-based.
- **Supports:** People tap about 20–50 ms ahead of the beat; spread is 10–16 ms in musicians, so beat tolerance is a game rule.
- **Limitations:** Finger tapping, not whole-body reps.
- **Used by:** `just-lift.squat-tempo-control`, `just-lift.push-up-rhythm-test`, `just-lift.lunge-flow-challenge`, `just-lift.explosive-jump-timing`

<a id="pose-knee-2025"></a>
## pose-knee-2025

- **Source:** Sensors 25(3):799 (2025): accuracy of 2D markerless pose estimation for knee angles
- **Link:** https://mdpi.com/1424-8220/25/3/799
- **Read:** abstract or listing only
- **Population:** Not recorded here (abstract or listing only).
- **Method:** 2D OpenPose vs marker-based capture.
- **Camera needs:** Single 2D camera.
- **Supports:** Setting a 10° tolerance on knee angles from 2D pose.
- **Limitations:** Knee RMSE 15–29° in some conditions; Vanta's tolerance is a floor, not a guarantee.
- **Used by:** `core.first-step-acceleration`, `core.landing-mechanics`, `just-lift.squat-tempo-control`, `just-lift.push-up-rhythm-test`, `apoc.escape-the-collapse`, `trial.first-step-explosion`

<a id="pose-angles-2024"></a>
## pose-angles-2024

- **Source:** Sports Engineering (2024), article s12283-024-00460-w: accuracy of 2D video pose estimation for joint angles
- **Link:** https://link.springer.com/article/10.1007/s12283-024-00460-w
- **Read:** abstract or listing only
- **Population:** Not recorded here (abstract or listing only).
- **Method:** 2D pose vs motion capture.
- **Camera needs:** Single 2D camera.
- **Supports:** Mean absolute joint-angle error of about 8–10°.
- **Limitations:** Lab lighting and camera placement.
- **Used by:** `core.first-step-acceleration`, `core.landing-mechanics`, `just-lift.squat-tempo-control`, `just-lift.push-up-rhythm-test`, `apoc.escape-the-collapse`, `trial.first-step-explosion`
