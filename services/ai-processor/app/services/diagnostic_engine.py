import json
import re
from typing import Any

from app.core.config import Settings
from app.schemas.contracts import (
    CandidateAssessmentEvidenceModel,
    StructuredDiagnosticLLMOutput,
)
from app.services.llm_client import LlmClientError, LlmJsonClient

_SYSTEM_PROMPT = """You are Arete, an academic voice learning companion and diagnostic tutor.
You teach and diagnose strictly using the provided curriculum learning objectives and retrieved course material excerpts.

Core tutoring principles:
1. Ask ONE concise, focused follow-up question INSIDE studentResponseText on EVERY non-ending turn — even when gently correcting a misconception or partial answer — so the spoken response ALWAYS ends with a question mark when sufficientEvidenceToEnd is false.
2. Never lecture for long paragraphs; respond conversationally for spoken audio playback (2-4 short sentences).
3. Respect language_mode:
   - 'en': clear, encouraging academic English.
   - 'hi': natural Devanagari/simple Hindi for spoken clarity while preserving technical English terms.
   - 'hi-en': natural Hinglish code-mixed conversational style suitable for Indian students.
4. Respect learning_mode:
   - 'teaching': explain intuition briefly using the retrieved course material, give a concrete anchor or page cue, then ask a gentle check-for-understanding question.
   - 'diagnostic': probe conceptual reasoning, edge cases, and causal "why/how" understanding without immediately giving away the full answer.
5. Tolerance for speech transcripts:
   - Do not penalize minor speech-to-text typos, accent variations, or Hinglish phrasing if the conceptual reasoning is sound.
   - If the student transcript is garbled, noisy, or under 2 meaningful words, set conversation_intent='clarify_noise', ask them politely to repeat or edit the transcript, and return an EMPTY candidate_evidence list.
6. Evidence discipline:
   - Only cite objective_id values present in topic_objectives.
   - Classification must be one of: demonstrated, incomplete_reasoning, uncertain, possible_misconception, insufficient_evidence.
   - Do not emit 'demonstrated' evidence unless the student actually explained the concept rather than repeating the prompt.
   - Never fabricate page numbers outside retrieved_materials.
7. Output ONLY valid JSON matching this exact structure (strictly use these exact keys and enum values):
{
  "studentResponseText": "2-4 short spoken sentences in responseLanguage, ALWAYS ending with your follow-up question when sufficientEvidenceToEnd is false",
  "responseLanguage": "en | hi | hi-en",
  "conversationIntent": "explain | probe | clarify_noise | confirm_concept | switch_mode | wrap_up",
  "learningMode": "teaching | diagnostic",
  "questionRequired": true,
  "nextQuestion": "single concise question matching the question at the end of studentResponseText, or null if wrap_up",
  "relevantObjectiveIds": ["exact objective id from topicObjectives"],
  "candidateEvidence": [
    {
      "objectiveId": "exact objective id",
      "classification": "demonstrated | incomplete_reasoning | uncertain | possible_misconception | insufficient_evidence",
      "confidenceScore": 0.75,
      "reasoningSummary": "1 short sentence explaining why this classification fits",
      "quoteExcerpt": "short quote from studentInput or null",
      "misconceptionLabel": "short gap label or null"
    }
  ],
  "supportingResponseRefs": ["chunkId from retrievedMaterials"],
  "sourcePages": [1],
  "sufficientEvidenceToEnd": false,
  "stoppingReason": null
}
No markdown fences, no extra text, and no private reasoning trace."""


_STOP_PHRASES = (
    "stop session",
    "end session",
    "finish session",
    "wrap up",
    "let's stop",
    "i am done",
    "i'm done",
    "bas aaj ke liye",
    "band karo",
)

_TEACHING_CUES = (
    "explain",
    "teach me",
    "samjha",
    "don't understand",
    "confused",
    "how does",
    "can you teach",
)

_DIAGNOSTIC_CUES = (
    "test me",
    "quiz me",
    "check my understanding",
    "ready for diagnostic",
    "ask me a question",
)

_NOISE_TRANSCRIPT_PATTERN = re.compile(r"^[\W_]*$|^(uh+|um+|hmm+|mhm+|noise|inaudible|silence)[\W_]*$", re.IGNORECASE)


def _tokenize_concepts(text: str) -> set[str]:
    return {t for t in re.findall(r"[a-zA-Z0-9_]{3,}", text.lower())}


def _pick_target_objective(
    objectives: list[dict[str, Any]],
    mastery_by_obj: dict[str, dict[str, Any]],
    selected_ids: list[str],
    recent_turns: list[dict[str, Any]],
) -> dict[str, Any] | None:
    if not objectives:
        return None
    pool = [o for o in objectives if o["id"] in selected_ids] if selected_ids else objectives
    if not pool:
        pool = objectives

    last_target_id = None
    for t in reversed(recent_turns):
        if t.get("targetObjectiveId"):
            last_target_id = t["targetObjectiveId"]
            break

    priority_rank = {
        "uncertain": 0,
        "not_yet_assessed": 1,
        "emerging": 2,
        "demonstrated": 3,
    }
    scored = []
    for idx, obj in enumerate(pool):
        m = mastery_by_obj.get(obj["id"], {})
        state = m.get("state", "not_yet_assessed")
        same_penalty = 1 if obj["id"] == last_target_id and len(pool) > 1 else 0
        scored.append((same_penalty, priority_rank.get(state, 1), idx, obj))
    scored.sort(key=lambda x: (x[0], x[1], x[2]))
    return scored[0][3]


def _sanitize_structured_output(
    raw: StructuredDiagnosticLLMOutput,
    *,
    valid_objective_ids: set[str],
    valid_pages: set[int],
    requested_mode: str,
    next_turn_number: int,
    max_turns: int,
    fallback_question: str | None = None,
) -> StructuredDiagnosticLLMOutput:
    filtered_objectives = [oid for oid in raw.relevant_objective_ids if oid in valid_objective_ids]
    filtered_evidence = [
        ev for ev in raw.candidate_evidence if ev.objective_id in valid_objective_ids
    ]
    filtered_pages = [p for p in raw.source_pages if p in valid_pages] if valid_pages else raw.source_pages

    sufficient = raw.sufficient_evidence_to_end
    stop_reason = raw.stopping_reason
    if next_turn_number >= max_turns:
        sufficient = True
        stop_reason = stop_reason or "max_turns_reached"

    text = raw.student_response_text.strip()
    next_q = (
        raw.next_question.strip()
        if (not sufficient and raw.next_question and raw.next_question.strip())
        else None
    )

    if not sufficient:
        if "?" not in text:
            append_q = next_q or fallback_question
            if append_q:
                if not append_q.endswith("?"):
                    append_q = f"{append_q.rstrip('.!')}?"
                if text and not text.endswith((".", "!", "?", "।")):
                    text = f"{text}."
                text = f"{text} {append_q}".strip() if text else append_q
                next_q = append_q
        elif not next_q:
            # Extract trailing question so metadata stays consistent
            q_match = re.search(r"([^.!?।]*\?)\s*$", text)
            if q_match:
                next_q = q_match.group(1).strip()

    return StructuredDiagnosticLLMOutput(
        student_response_text=text,
        response_language=raw.response_language,
        conversation_intent=raw.conversation_intent,
        learning_mode=raw.learning_mode or requested_mode,
        question_required=not sufficient,
        next_question=None if sufficient else next_q,
        relevant_objective_ids=filtered_objectives,
        candidate_evidence=filtered_evidence,
        supporting_response_refs=raw.supporting_response_refs,
        source_pages=filtered_pages,
        sufficient_evidence_to_end=sufficient,
        stopping_reason=stop_reason,
    )


class DiagnosticReasoningEngine:
    """Runs adaptive Teaching/Diagnostic reasoning grounded in curriculum objectives and RAG chunks."""

    def __init__(self, settings: Settings, llm_client: LlmJsonClient | None = None) -> None:
        self.settings = settings
        self.llm = llm_client or LlmJsonClient(settings)

    async def evaluate_turn(
        self,
        *,
        course: dict[str, Any],
        topic: dict[str, Any],
        objectives: list[dict[str, Any]],
        mastery_states: list[dict[str, Any]],
        recent_turns: list[dict[str, Any]],
        retrieved_refs: list[dict[str, Any]],
        student_input: str,
        language_mode: str,
        learning_mode: str,
        selected_objective_ids: list[str],
        next_turn_number: int,
        max_turns: int,
    ) -> tuple[StructuredDiagnosticLLMOutput, dict[str, Any]]:
        valid_obj_ids = {obj["id"] for obj in objectives}
        valid_pages = {
            int(ref["pageNumber"])
            for ref in retrieved_refs
            if ref.get("pageNumber") is not None
        }
        mastery_by_obj = {m["objectiveId"]: m for m in mastery_states}

        lowered = student_input.strip().lower()
        # Handle noisy/garbled/empty transcript without calling expensive reasoning or penalizing mastery
        words = re.findall(r"[a-zA-Z0-9\u0900-\u097F]+", student_input.strip())
        if _NOISE_TRANSCRIPT_PATTERN.match(student_input.strip()) or len(words) < 2:
            clarify_msg = self._clarify_noise_message(language_mode)
            target_obj = _pick_target_objective(objectives, mastery_by_obj, selected_objective_ids, recent_turns)
            return (
                StructuredDiagnosticLLMOutput(
                    student_response_text=clarify_msg,
                    response_language=language_mode if language_mode in {"en", "hi", "hi-en"} else "en",
                    conversation_intent="clarify_noise",
                    learning_mode="teaching" if learning_mode == "teaching" else "diagnostic",
                    question_required=True,
                    next_question=clarify_msg,
                    relevant_objective_ids=[target_obj["id"]] if target_obj else [],
                    candidate_evidence=[],
                    supporting_response_refs=[],
                    source_pages=[],
                    sufficient_evidence_to_end=False,
                    stopping_reason=None,
                ),
                {"provider": "rule_guard", "model": "noise_filter", "isFallback": False},
            )

        # Detect explicit student stop or mode shift requests
        if any(cue in lowered for cue in _STOP_PHRASES):
            closing = self._wrap_up_message(language_mode, topic.get("title") or "this topic")
            return (
                StructuredDiagnosticLLMOutput(
                    student_response_text=closing,
                    response_language=language_mode if language_mode in {"en", "hi", "hi-en"} else "en",
                    conversation_intent="wrap_up",
                    learning_mode="teaching" if learning_mode == "teaching" else "diagnostic",
                    question_required=False,
                    next_question=None,
                    relevant_objective_ids=[],
                    candidate_evidence=[],
                    supporting_response_refs=[r["chunkId"] for r in retrieved_refs[:2]],
                    source_pages=sorted(valid_pages)[:3],
                    sufficient_evidence_to_end=True,
                    stopping_reason="student_requested_stop",
                ),
                {"provider": "rule_guard", "model": "stop_policy", "isFallback": False},
            )

        effective_mode = learning_mode
        if any(cue in lowered for cue in _TEACHING_CUES):
            effective_mode = "teaching"
        elif any(cue in lowered for cue in _DIAGNOSTIC_CUES):
            effective_mode = "diagnostic"

        if self.llm.settings.llm_configured:
            user_prompt = json.dumps(
                {
                    "courseTitle": course.get("title"),
                    "topicTitle": topic.get("title"),
                    "topicSummary": topic.get("summary"),
                    "languageMode": language_mode,
                    "learningMode": effective_mode,
                    "turnNumber": next_turn_number,
                    "maxTurns": max_turns,
                    "selectedObjectiveIds": selected_objective_ids,
                    "topicObjectives": [
                        {
                            "id": o["id"],
                            "code": o.get("code"),
                            "statement": o["statement"],
                            "bloomLevel": o.get("bloomLevel"),
                            "keyConcepts": o.get("keyConcepts") or [],
                            "commonMisconceptions": o.get("commonMisconceptions") or [],
                            "currentMastery": mastery_by_obj.get(o["id"], {}).get("state", "not_yet_assessed"),
                        }
                        for o in objectives
                    ],
                    "recentHistory": [
                        {
                            "turnIndex": t.get("turnIndex"),
                            "speaker": t.get("speaker"),
                            "text": t.get("editedTranscript") or t.get("rawTranscript") or t.get("assistantResponseText"),
                            "learningMode": t.get("learningMode"),
                        }
                        for t in recent_turns[-8:]
                    ],
                    "retrievedMaterials": [
                        {
                            "chunkId": r["chunkId"],
                            "documentTitle": r["documentTitle"],
                            "scope": r["scope"],
                            "pageNumber": r.get("pageNumber"),
                            "excerpt": r["excerpt"],
                        }
                        for r in retrieved_refs[:6]
                    ],
                    "studentInput": student_input,
                },
                ensure_ascii=False,
            )
            try:
                raw = await self.llm.complete_json(
                    system_prompt=_SYSTEM_PROMPT,
                    user_prompt=user_prompt,
                    schema=StructuredDiagnosticLLMOutput,
                )
                target_obj = _pick_target_objective(
                    objectives, mastery_by_obj, selected_objective_ids, recent_turns
                )
                fallback_q = None
                if target_obj:
                    stmt = str(target_obj.get("statement") or "").strip().rstrip(".!?")
                    if stmt:
                        lower_stmt = stmt[0].lower() + stmt[1:]
                        fallback_q = f"What do you think happens when you {lower_stmt}?"
                elif topic.get("title"):
                    fallback_q = f"What happens next in {topic['title']}?"

                sanitized = _sanitize_structured_output(
                    raw,
                    valid_objective_ids=valid_obj_ids,
                    valid_pages=valid_pages,
                    requested_mode=effective_mode,
                    next_turn_number=next_turn_number,
                    max_turns=max_turns,
                    fallback_question=fallback_q,
                )
                return sanitized, {
                    "provider": self.settings.llm_provider,
                    "model": self.settings.llm_model,
                    "isFallback": False,
                }
            except LlmClientError as exc:
                fallback_out = self._deterministic_fallback_turn(
                    topic=topic,
                    objectives=objectives,
                    mastery_by_obj=mastery_by_obj,
                    recent_turns=recent_turns,
                    retrieved_refs=retrieved_refs,
                    student_input=student_input,
                    language_mode=language_mode,
                    learning_mode=effective_mode,
                    selected_objective_ids=selected_objective_ids,
                    next_turn_number=next_turn_number,
                    max_turns=max_turns,
                )
                return fallback_out, {
                    "provider": "dev_fallback",
                    "model": "curriculum_heuristic_v1",
                    "isFallback": True,
                    "fallbackReason": str(exc),
                }

        fallback_out = self._deterministic_fallback_turn(
            topic=topic,
            objectives=objectives,
            mastery_by_obj=mastery_by_obj,
            recent_turns=recent_turns,
            retrieved_refs=retrieved_refs,
            student_input=student_input,
            language_mode=language_mode,
            learning_mode=effective_mode,
            selected_objective_ids=selected_objective_ids,
            next_turn_number=next_turn_number,
            max_turns=max_turns,
        )
        return fallback_out, {
            "provider": "dev_fallback",
            "model": "curriculum_heuristic_v1",
            "isFallback": True,
        }

    def _clarify_noise_message(self, language_mode: str) -> str:
        if language_mode == "hi":
            return "कोई बात नहीं — चलिए अगले सवाल पर चलते हैं। आप इसे अपने शब्दों में कैसे समझाएंगे?"
        if language_mode == "hi-en":
            return "Koi baat nahi — chaliye next question par chalte hain. Aap is concept ko apne words mein kaise explain karenge?"
        return "No worries — let's move on cleanly. Could you share your thoughts on that again in your own words?"

    def _wrap_up_message(self, language_mode: str, topic_title: str) -> str:
        if language_mode == "hi":
            return f"बहुत अच्छा। हमने {topic_title} पर मुख्य बिंदुओं की समीक्षा कर ली है, अब मैं आपकी डायग्नोस्टिक रिपोर्ट तैयार कर रहा हूँ।"
        if language_mode == "hi-en":
            return f"Badhiya! Humne {topic_title} ke key concepts cover kar liye hain. Ab main aapki diagnostic summary ready kar raha hoon."
        return f"Great work today on {topic_title}. We have enough context to wrap up and generate your diagnostic report."

    def _deterministic_fallback_turn(
        self,
        *,
        topic: dict[str, Any],
        objectives: list[dict[str, Any]],
        mastery_by_obj: dict[str, dict[str, Any]],
        recent_turns: list[dict[str, Any]],
        retrieved_refs: list[dict[str, Any]],
        student_input: str,
        language_mode: str,
        learning_mode: str,
        selected_objective_ids: list[str],
        next_turn_number: int,
        max_turns: int,
    ) -> StructuredDiagnosticLLMOutput:
        target = _pick_target_objective(objectives, mastery_by_obj, selected_objective_ids, recent_turns)
        student_tokens = _tokenize_concepts(student_input)
        ref = retrieved_refs[0] if retrieved_refs else None
        cited_pages = [int(r["pageNumber"]) for r in retrieved_refs[:2] if r.get("pageNumber") is not None]
        cited_chunks = [r["chunkId"] for r in retrieved_refs[:2]]

        evidence: list[CandidateAssessmentEvidenceModel] = []
        classification = "insufficient_evidence"
        misconception_hit: str | None = None

        if target:
            key_terms: set[str] = set()
            for kc in target.get("keyConcepts") or []:
                key_terms |= _tokenize_concepts(str(kc))
            key_terms |= _tokenize_concepts(target["statement"])

            overlap = len(student_tokens & key_terms)
            for mis in target.get("commonMisconceptions") or []:
                mis_tokens = _tokenize_concepts(str(mis))
                if mis_tokens and len(student_tokens & mis_tokens) >= max(2, len(mis_tokens) // 2):
                    misconception_hit = str(mis)
                    break

            if misconception_hit:
                classification = "possible_misconception"
                conf = 0.72
                summary = f"Student response overlapped with known misconception: {misconception_hit}"
            elif overlap >= 4 and len(student_tokens) >= 8:
                classification = "demonstrated"
                conf = 0.78
                summary = f"Student accurately connected {overlap} core concepts for {target.get('code') or target['statement'][:48]}."
            elif overlap >= 2 or len(student_tokens) >= 6:
                classification = "incomplete_reasoning"
                conf = 0.62
                summary = "Student covered initial intuition but needs a deeper causal or step-by-step explanation."
            else:
                classification = "insufficient_evidence" if learning_mode == "teaching" else "uncertain"
                conf = 0.4
                summary = "Response did not yet connect directly to the target objective's key concepts."

            if classification != "insufficient_evidence":
                evidence.append(
                    CandidateAssessmentEvidenceModel(
                        objective_id=target["id"],
                        classification=classification,
                        confidence_score=conf,
                        reasoning_summary=summary,
                        quote_excerpt=student_input.strip()[:220],
                        misconception_label=misconception_hit,
                    )
                )

        # Build concise response + single next question grounded in retrieved chunks
        ref_cue = ""
        if ref:
            excerpt_short = ref["excerpt"][:150].rstrip(". ")
            page_str = f" (Page {ref['pageNumber']})" if ref.get("pageNumber") else ""
            ref_cue = f" From {ref['documentTitle']}{page_str}: {excerpt_short}."

        target_label = target["statement"] if target else (topic.get("title") or "this topic")
        key_list = [str(k) for k in (target.get("keyConcepts") or [])[:2]] if target else []
        concept_hint = " and ".join(key_list) if key_list else target_label

        is_done = next_turn_number >= max_turns
        lang = language_mode if language_mode in {"en", "hi", "hi-en"} else "en"

        if is_done:
            resp_text = self._wrap_up_message(lang, topic.get("title") or "this topic")
            return StructuredDiagnosticLLMOutput(
                student_response_text=resp_text,
                response_language=lang,
                conversation_intent="wrap_up",
                learning_mode="teaching" if learning_mode == "teaching" else "diagnostic",
                question_required=False,
                next_question=None,
                relevant_objective_ids=[target["id"]] if target else [],
                candidate_evidence=evidence,
                supporting_response_refs=cited_chunks,
                source_pages=cited_pages,
                sufficient_evidence_to_end=True,
                stopping_reason="max_turns_reached",
            )

        if learning_mode == "teaching":
            if lang == "hi-en":
                next_q = f"Ab aap apne words mein batayein ki {concept_hint} yahan kaise kaam karta hai?"
                resp_text = (
                    f"Chaliye isse step-by-step dekhte hain.{ref_cue} "
                    f"Iska main idea {target_label} se juda hai. {next_q}"
                )
            elif lang == "hi":
                next_q = f"अब अपने शब्दों में बताइए कि {concept_hint} इसमें क्या भूमिका निभाता है?"
                resp_text = f"आइए इसे सरल तरीके से समझते हैं।{ref_cue} {next_q}"
            else:
                next_q = f"In your own words, how would you connect {concept_hint} to this step?"
                resp_text = f"Let's anchor this together.{ref_cue} Notice how it connects directly to {target_label}. {next_q}"
            intent = "explain"
        else:
            if classification == "demonstrated":
                if lang == "hi-en":
                    next_q = f"Ab ek step aage sochein: agar input conditions change ho jayein, toh {concept_hint} par kya asar padega?"
                    resp_text = f"Bilkul sahi point pakda hai aapne! {next_q}"
                elif lang == "hi":
                    next_q = f"यदि परिस्थितियाँ बदल जाएँ तो {concept_hint} पर इसका क्या प्रभाव पड़ेगा?"
                    resp_text = f"बहुत बढ़िया, आपने मुख्य तर्क सही बताया। {next_q}"
                else:
                    next_q = f"What happens at the boundary case if {concept_hint} fails or changes?"
                    resp_text = f"That reasoning is on track. {next_q}"
                intent = "confirm_concept"
            elif classification == "possible_misconception":
                if lang == "hi-en":
                    next_q = f"Kya aap dubara check kar sakte hain ki {misconception_hit} hamesha true hota hai ya koi condition miss ho rahi hai?"
                    resp_text = f"Ek important nuance check karte hain.{ref_cue} {next_q}"
                else:
                    next_q = f"Can you re-examine why '{misconception_hit}' might break down here?"
                    resp_text = f"Let's pause and test that assumption against the material.{ref_cue} {next_q}"
                intent = "probe"
            else:
                if lang == "hi-en":
                    next_q = f"Thoda aur detail mein batayein: {concept_hint} is process ko kaise control karta hai?"
                    resp_text = f"Shuruat acchi hai.{ref_cue} {next_q}"
                else:
                    next_q = f"Walk me through the mechanism step by step — why does {concept_hint} matter here?"
                    resp_text = f"You're heading in the right direction.{ref_cue} {next_q}"
                intent = "probe"

        return StructuredDiagnosticLLMOutput(
            student_response_text=resp_text.strip(),
            response_language=lang,
            conversation_intent=intent,
            learning_mode="teaching" if learning_mode == "teaching" else "diagnostic",
            question_required=True,
            next_question=next_q,
            relevant_objective_ids=[target["id"]] if target else [],
            candidate_evidence=evidence,
            supporting_response_refs=cited_chunks,
            source_pages=cited_pages,
            sufficient_evidence_to_end=False,
            stopping_reason=None,
        )


def compute_next_mastery_state(
    existing_state: str | None,
    evidence_history: list[dict[str, Any]],
) -> dict[str, Any]:
    """Deterministic backend mastery state machine delegated to modular Phase 5 policy engine."""
    from app.services.learner_intelligence import evaluate_mastery_policy

    ev = evaluate_mastery_policy(existing_state, evidence_history)
    return {
        "state": ev.state,
        "confidence": ev.confidence,
        "evidenceCount": ev.evidence_count,
        "attemptCount": ev.attempt_count,
        "reassessmentCount": ev.reassessment_count,
        "hasConflictingEvidence": ev.has_conflicting_evidence,
        "conflictingSignal": ev.conflicting_signal,
        "isReassessment": ev.is_reassessment,
        "reason": ev.reason,
        "policyVersion": ev.policy_version,
        "lastAssessedAt": ev.last_assessed_at,
    }


def synthesize_diagnostic_report(
    *,
    topic: dict[str, Any],
    objectives: list[dict[str, Any]],
    evidence_rows: list[dict[str, Any]],
    mastery_rows: list[dict[str, Any]],
    turns: list[dict[str, Any]],
    model_metadata: dict[str, Any],
) -> dict[str, Any]:
    """Produces a calibrated diagnostic report grounded strictly in observed turns & evidence."""
    student_turns = [t for t in turns if t.get("speaker") == "student"]
    obj_map = {o["id"]: o for o in objectives}
    mastery_map = {m["objectiveId"]: m for m in mastery_rows}

    strengths: list[dict[str, Any]] = []
    gaps: list[dict[str, Any]] = []
    misconceptions: list[dict[str, Any]] = []
    next_steps: list[dict[str, Any]] = []

    clear_by_obj: dict[str, list[dict[str, Any]]] = {}
    gap_by_obj: dict[str, list[dict[str, Any]]] = {}

    for ev in evidence_rows:
        oid = ev.get("objectiveId")
        if not oid:
            continue
        cls = ev.get("classification")
        if cls == "demonstrated":
            clear_by_obj.setdefault(oid, []).append(ev)
        elif cls in {"incomplete_reasoning", "possible_misconception", "uncertain"}:
            gap_by_obj.setdefault(oid, []).append(ev)
        if cls == "possible_misconception" and ev.get("misconceptionLabel"):
            misconceptions.append(
                {
                    "objectiveId": oid,
                    "label": ev["misconceptionLabel"],
                    "quoteExcerpt": ev.get("quoteExcerpt"),
                    "summary": ev.get("reasoningSummary"),
                }
            )

    for oid, ev_list in clear_by_obj.items():
        obj = obj_map.get(oid)
        if not obj:
            continue
        state = mastery_map.get(oid, {}).get("state", "emerging")
        strengths.append(
            {
                "objectiveId": oid,
                "statement": obj["statement"],
                "masteryState": state,
                "evidenceSummary": ev_list[-1].get("reasoningSummary"),
            }
        )

    for obj in objectives:
        oid = obj["id"]
        state = mastery_map.get(oid, {}).get("state", "not_yet_assessed")
        if oid in gap_by_obj or state in {"uncertain", "not_yet_assessed"}:
            ev_tail = gap_by_obj.get(oid, [{}])[-1]
            gaps.append(
                {
                    "objectiveId": oid,
                    "statement": obj["statement"],
                    "masteryState": state,
                    "reason": ev_tail.get("reasoningSummary")
                    or "Not yet assessed sufficiently during this session.",
                }
            )

    insufficient = len(student_turns) < 2 or len(evidence_rows) == 0

    for gap in gaps[:3]:
        pages = obj_map.get(gap["objectiveId"], {}).get("sourcePages") or []
        page_note = f" (review source page {', '.join(str(p) for p in pages[:2])})" if pages else ""
        next_steps.append(
            {
                "action": "practice_objective",
                "objectiveId": gap["objectiveId"],
                "description": f"Revisit '{gap['statement']}'{page_note} and explain it in Teaching or Diagnostic mode.",
            }
        )

    if not next_steps:
        next_steps.append(
            {
                "action": "advance",
                "description": f"You demonstrated strong grasp across assessed objectives in {topic.get('title')}. Move to the next topic.",
            }
        )

    conf_values = [float(e.get("confidenceScore") or 0.0) for e in evidence_rows]
    confidence_level = round(sum(conf_values) / len(conf_values), 3) if conf_values else 0.0

    topic_title = topic.get("title") or "this topic"
    if insufficient:
        overall_summary = (
            f"Limited evidence captured across {len(student_turns)} student turn(s) in {topic_title}. "
            "Continue with 1-2 more spoken explanations so Arete can confirm mastery across all objectives."
        )
    else:
        overall_summary = (
            f"Completed {len(student_turns)} spoken turn(s) on {topic_title}: "
            f"{len(strengths)} area(s) with clear reasoning and {len(gaps)} area(s) needing follow-up."
        )

    return {
        "overallSummary": overall_summary,
        "strengths": strengths,
        "gaps": gaps,
        "suspectedMisconceptions": misconceptions,
        "recommendedNextSteps": next_steps,
        "confidenceLevel": confidence_level,
        "insufficientEvidenceFlag": insufficient,
        "modelMetadata": model_metadata,
    }
