import os
from docx.shared import Inches, Pt, RGBColor, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.section import WD_SECTION
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls
from doc_helpers import add_para, add_field, BLUE_RGB, NAVY_RGB, MUTED_RGB

LOGO_PATH = os.path.join(os.path.dirname(__file__), "media", "image1.jpeg")


def _centered(doc, text, size=12, bold=False, italic=False, color=None, space_after=4, space_before=0):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.line_spacing = 1.25
    p.paragraph_format.space_before = Pt(space_before)
    p.paragraph_format.space_after = Pt(space_after)
    r = p.add_run(text)
    r.font.name = "Times New Roman"
    r.font.size = Pt(size)
    r.bold = bold
    r.italic = italic
    if color:
        r.font.color.rgb = color
    return p


def _build_cover_or_title_page(doc, is_cover=True):
    if os.path.exists(LOGO_PATH):
        p_logo = doc.add_paragraph()
        p_logo.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p_logo.paragraph_format.space_after = Pt(6)
        p_logo.add_run().add_picture(LOGO_PATH, width=Inches(1.35))

    _centered(doc, "ECHELON INSTITUTE OF TECHNOLOGY, FARIDABAD", size=16, bold=True, color=BLUE_RGB, space_after=2)
    _centered(doc, 'An Initiative by "The Last Centre" — Transforming the Education', size=10.5, italic=True, color=MUTED_RGB, space_after=4)
    _centered(doc, "Department of Computer Applications", size=14, bold=True, color=NAVY_RGB, space_after=14)

    p_line = doc.add_paragraph()
    p_line.paragraph_format.space_after = Pt(14)
    p_line._p.get_or_add_pPr().append(
        parse_xml(f'<w:pBdr {nsdecls("w")}><w:bottom w:val="single" w:sz="12" w:space="1" w:color="1E3A8A"/></w:pBdr>')
    )

    _centered(doc, "MINOR PROJECT REPORT" if is_cover else "PROJECT REPORT", size=16, bold=True, color=NAVY_RGB, space_after=4)
    _centered(doc, "Skill Enhancement Course — Minor Project (Subject Code: BCG-313-V)", size=12, bold=True, color=MUTED_RGB, space_after=4)
    _centered(doc, "Bachelor of Computer Applications (BCA) — 5th Semester (Section: General)", size=12, bold=False, space_after=18)

    _centered(doc, '“SLATE – A Browser-Based Lecture Transcription and AI-Assisted Notes Platform”', size=15.5, bold=True, color=BLUE_RGB, space_after=18)
    _centered(doc, "Team Name: Larpers", size=12.5, bold=True, color=NAVY_RGB, space_after=16)

    # Two-column borderless table for Submitted By / Submitted To
    tbl = doc.add_table(rows=1, cols=2)
    tbl.autofit = False
    c0, c1 = tbl.rows[0].cells[0], tbl.rows[0].cells[1]
    c0.width = Inches(3.4)
    c1.width = Inches(2.9)

    p0 = c0.paragraphs[0]
    p0.paragraph_format.line_spacing = 1.35
    r = p0.add_run("SUBMITTED BY:\n")
    r.bold = True
    r.font.name = "Times New Roman"
    r.font.size = Pt(11.5)
    members = (
        "Adarsh Tiwari   (24-BCA-GEN-004)\n"
        "Aman                 (24-BCA-GEN-009)\n"
        "Amit Singh        (24-BCA-GEN-014)\n"
        "Dev Siwach       (24-BCA-GEN-035)\n"
        "Tanisha             (24-BCA-GEN-114)"
    )
    rm = p0.add_run(members)
    rm.font.name = "Times New Roman"
    rm.font.size = Pt(11)

    p1 = c1.paragraphs[0]
    p1.paragraph_format.line_spacing = 1.35
    r2 = p1.add_run("SUBMITTED TO (PROJECT GUIDE):\n")
    r2.bold = True
    r2.font.name = "Times New Roman"
    r2.font.size = Pt(11.5)
    guide = (
        "Mr. Ranjeet Kumar Roy\n"
        "Assistant Professor\n"
        "Department of Computer Applications\n"
        "Echelon Institute of Technology"
    )
    rg = p1.add_run(guide)
    rg.font.name = "Times New Roman"
    rg.font.size = Pt(11)

    _centered(doc, "Submission Date: November 2026", size=12, bold=True, color=NAVY_RGB, space_before=28, space_after=0)


def build_front_matter(doc):
    # 1. Cover Page
    _build_cover_or_title_page(doc, is_cover=True)

    # 2. Blank Flyleaf Page
    doc.add_page_break()
    _centered(doc, "", size=12)

    # 3. Title Page
    doc.add_page_break()
    _build_cover_or_title_page(doc, is_cover=False)

    # 4. Certificate Page
    doc.add_page_break()
    _centered(doc, "CERTIFICATE", size=16, bold=True, color=BLUE_RGB, space_after=14)
    add_para(
        doc,
        "This is to certify that the Minor Project Report entitled “SLATE – A Browser-Based Lecture Transcription and AI-Assisted Notes Platform” submitted in partial fulfillment of the requirements for the award of the degree of Bachelor of Computer Applications (BCA), 5th Semester (Section: General), Skill Enhancement Course — Minor Project (Subject Code: BCG-313-V), is a bonafide and authentic record of the original work carried out by Adarsh Tiwari (24-BCA-GEN-004), Aman (24-BCA-GEN-009), Amit Singh (24-BCA-GEN-014), Dev Siwach (24-BCA-GEN-035), and Tanisha (24-BCA-GEN-114) (Team: Larpers) during the academic period July 2026 – November 2026 at Echelon Institute of Technology, Faridabad, under my supervision and guidance.",
        space_after=12,
    )
    add_para(
        doc,
        "To the best of our knowledge, the matter embodied in this report has not been submitted to any other University or Institute for the award of any degree or diploma.",
        space_after=24,
    )

    # Signature blocks
    sig_tbl = doc.add_table(rows=2, cols=2)
    sig_tbl.autofit = False
    for row in sig_tbl.rows:
        row.cells[0].width = Inches(3.2)
        row.cells[1].width = Inches(3.1)
    p_guide = sig_tbl.rows[0].cells[0].paragraphs[0]
    p_guide.paragraph_format.line_spacing = 1.25
    r = p_guide.add_run("\n\n___________________________\nMr. Ranjeet Kumar Roy\nProject Guide (Assistant Professor)\nDepartment of Computer Applications")
    r.font.name = "Times New Roman"
    r.font.size = Pt(11)

    p_hod = sig_tbl.rows[0].cells[1].paragraphs[0]
    p_hod.paragraph_format.line_spacing = 1.25
    r = p_hod.add_run("\n\n___________________________\nMs. Shallu Haseeja\nHead of Department (HOD)\nDepartment of Computer Applications")
    r.font.name = "Times New Roman"
    r.font.size = Pt(11)

    p_cands = sig_tbl.rows[1].cells[0].paragraphs[0]
    p_cands.paragraph_format.line_spacing = 1.3
    r = p_cands.add_run(
        "\n\nTeam Signatures:\n"
        "1. Adarsh Tiwari (24-BCA-GEN-004): ____________\n"
        "2. Aman (24-BCA-GEN-009): __________________\n"
        "3. Amit Singh (24-BCA-GEN-014): _____________"
    )
    r.font.name = "Times New Roman"
    r.font.size = Pt(10.5)

    p_cands2 = sig_tbl.rows[1].cells[1].paragraphs[0]
    p_cands2.paragraph_format.line_spacing = 1.3
    r = p_cands2.add_run(
        "\n\n\n"
        "4. Dev Siwach (24-BCA-GEN-035): _____________\n"
        "5. Tanisha (24-BCA-GEN-114): ________________"
    )
    r.font.name = "Times New Roman"
    r.font.size = Pt(10.5)

    # 5. Declaration Page
    doc.add_page_break()
    _centered(doc, "DECLARATION", size=16, bold=True, color=BLUE_RGB, space_after=14)
    add_para(
        doc,
        "We hereby declare that the project work entitled “SLATE – A Browser-Based Lecture Transcription and AI-Assisted Notes Platform” submitted to the Department of Computer Applications, Echelon Institute of Technology, Faridabad, for the Skill Enhancement Course — Minor Project (BCG-313-V) during July 2026 – November 2026, is a record of an original work done by us under the guidance of Mr. Ranjeet Kumar Roy, Assistant Professor, Department of Computer Applications.",
        space_after=12,
    )
    add_para(
        doc,
        "We further declare that this project report is based on our actual implementation, testing, and verification of the Slate software platform, and has not been copied or submitted elsewhere for any academic credit or degree.",
        space_after=24,
    )
    for name, roll in [
        ("Adarsh Tiwari", "24-BCA-GEN-004"),
        ("Aman", "24-BCA-GEN-009"),
        ("Amit Singh", "24-BCA-GEN-014"),
        ("Dev Siwach", "24-BCA-GEN-035"),
        ("Tanisha", "24-BCA-GEN-114"),
    ]:
        add_para(doc, f"{name} ({roll})  —  Signature: _______________________", space_after=10)

    # 6. Acknowledgement Page
    doc.add_page_break()
    _centered(doc, "ACKNOWLEDGEMENT", size=16, bold=True, color=BLUE_RGB, space_after=14)
    add_para(
        doc,
        "We express our sincere gratitude to Mr. Ranjeet Kumar Roy, Assistant Professor, Department of Computer Applications, Echelon Institute of Technology, Faridabad, for his invaluable guidance, continuous encouragement, and constructive feedback throughout the design, implementation, and documentation of this Minor Project (BCG-313-V).",
        space_after=10,
    )
    add_para(
        doc,
        "We extend our heartfelt thanks to Ms. Shaifu Haseeja, Head of Department, Department of Computer Applications, for providing the academic environment, institutional resources, and motivation necessary to complete this project successfully.",
        space_after=10,
    )
    add_para(
        doc,
        "We are also grateful to all faculty members of the Department of Computer Applications and our peers for their insightful suggestions during review sessions, as well as the open-source communities behind React, TypeScript, Node.js, PostgreSQL, Prisma, Valkey/Redis, BullMQ, FFmpeg, and Whisper whose tools enabled the realization of Slate.",
        space_after=18,
    )
    add_para(doc, "Team Larpers — Adarsh Tiwari, Aman, Amit Singh, Dev Siwach, Tanisha", bold_prefix="Submitted by: ", space_after=6)

    # 7. Abstract
    doc.add_page_break()
    _centered(doc, "ABSTRACT", size=16, bold=True, color=BLUE_RGB, space_after=14)
    add_para(
        doc,
        "Slate is a browser-based, institution-oriented lecture transcription and AI-assisted study notes platform designed to convert classroom audio recordings into structured, teacher-verified academic material. In many colleges a lecture is delivered once and is documented only through a student’s handwritten notes [15]; even where recordings exist, they are usually stored as long, unindexed audio or video files in which finding a single explanation means listening through the whole session. Students who miss a class or need to revise before examinations therefore depend on incomplete notes, while teachers spend considerable time preparing written material by hand. Recent progress in automatic speech recognition (ASR) and large language models (LLMs) makes it practical to automate the first draft of this work [1][2], but fully automated output can contain recognition errors and unsupported statements [12], so it should not reach learners without academic supervision.",
    )
    add_para(
        doc,
        "Slate addresses these challenges through a staged, teacher-supervised workflow: an authorized teacher uploads an audio-only lecture recording, the API validates the media stream using FFprobe and enqueues an asynchronous speech-to-text (STT) and diarization pipeline via a transactional outbox, Valkey/Redis [10], and BullMQ [9] to produce a timestamped transcript [1] supporting English, Hindi, and code-switched Hinglish audio. The teacher reviews and edits the transcript with optimistic concurrency version control, and an LLM adapter [2] generates schema-validated, topic-based lecture notes containing a grounded overview, key points, definitions, methods, examples, and Q&A recaps. Generated notes remain in a draft state until the teacher reviews, edits, and manually publishes them for enrolled students.",
    )
    add_para(
        doc,
        "Academic content is organized across an institutional hierarchy—Institute, Department, Course, Semester, Subject, and Lecture—governed by centralized role-based access control (RBAC) [14] and HttpOnly cookie sessions with Argon2id password hashing and CSRF protection. Enrolled students can search published transcripts and notes via PostgreSQL full-text search, export study guides in TXT, Markdown, DOCX, and PDF formats, play audio streams (when enabled), and track processing status, while teachers and administrators can issue revocable read-only share links and manage soft-deleted lectures in a 30-day Recycle Bin.",
    )
    add_para(
        doc,
        "The platform is implemented as a TypeScript monorepo using React 19 [6], Vite, and Tailwind CSS on the front end; Node.js 24 LTS [7] and Express on the back end; PostgreSQL 18 [8] accessed through Prisma 7 ORM for relational persistence; and Valkey/Redis [10] with BullMQ [9] for background workers. Slate supports configurable STT, diarization, and LLM providers through environment variable secret references (supporting local Whisper/NVIDIA GPU inference or cloud APIs) and has been verified through 73 unit tests, 14 live integration tests, and 6 end-to-end Playwright Chromium acceptance suites.",
    )

    # 8. Table of Contents, List of Figures, List of Tables
    doc.add_page_break()
    _centered(doc, "TABLE OF CONTENTS", size=16, bold=True, color=BLUE_RGB, space_after=10)
    p_toc = doc.add_paragraph()
    add_field(p_toc, 'TOC \\o "1-3" \\h \\z \\u')

    doc.add_page_break()
    _centered(doc, "LIST OF FIGURES", size=16, bold=True, color=BLUE_RGB, space_after=10)
    p_lof = doc.add_paragraph()
    add_field(p_lof, 'TOC \\h \\z \\t "FigureCaption,1"')

    doc.add_page_break()
    _centered(doc, "LIST OF TABLES", size=16, bold=True, color=BLUE_RGB, space_after=10)
    p_lot = doc.add_paragraph()
    add_field(p_lot, 'TOC \\h \\z \\t "TableCaption,1"')

    # Start Main Section (Numbered from Page 1)
    main_sec = doc.add_section(WD_SECTION.NEW_PAGE)
    main_sec.page_width = Cm(21.0)
    main_sec.page_height = Cm(29.7)
    main_sec.top_margin = Inches(1.0)
    main_sec.bottom_margin = Inches(1.0)
    main_sec.left_margin = Inches(1.0)
    main_sec.right_margin = Inches(1.0)
    return main_sec
