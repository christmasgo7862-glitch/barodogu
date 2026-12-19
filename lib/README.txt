바로도구함 공용 라이브러리 (외부 CDN 대신 이 저장소에서 직접 제공)
- 바깥 CDN(cdnjs·jsdelivr·tessdata)이 해킹되거나 바뀌어도 바로도구함 도구는 영향을 받지 않도록 같은 버전을 그대로 옮겨 둠
- xlsx-0.18.5 (SheetJS, Apache-2.0) / exceljs-4.4.0 (MIT) / leaflet-1.9.4 (BSD-2-Clause) / pdfjs-3.11.174 (Mozilla pdf.js, Apache-2.0)
- tesseract-4.1.4, tesseract-5.1.1, tesseract-core-4.0.4, tesseract-core-5.1.1 (tesseract.js, Apache-2.0)
  · tesseract.min.js / worker.min.js 는 내려받는 주소만 이 저장소(lib)로 바꾸도록 고침 (계산·인식 방식은 그대로)
- tessdata/4.0.0, tesseract.js-data/*/4.0.0_best_int (Tesseract 학습 데이터 kor·eng, Apache-2.0)
각 폴더의 LICENSE.txt 참고
