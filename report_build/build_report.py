import os
import sys

sys.path.insert(0, os.path.dirname(__file__))

from doc_helpers import create_base_document, setup_main_section_headers_footers
from front_matter import build_front_matter
from chapter1 import build_chapter1
from chapter2 import build_chapter2
from chapter3 import build_chapter3
from chapter4 import build_chapter4
from chapter5_refs import build_chapter5_and_refs

OUT_DOCX = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "Slate_Minor_Project_Report.docx"))


def main():
    doc = create_base_document()
    main_sec = build_front_matter(doc)
    setup_main_section_headers_footers(main_sec)
    build_chapter1(doc)
    build_chapter2(doc)
    build_chapter3(doc)
    build_chapter4(doc)
    build_chapter5_and_refs(doc)
    doc.save(OUT_DOCX)
    print(f"Saved DOCX: {OUT_DOCX}")


if __name__ == "__main__":
    main()
