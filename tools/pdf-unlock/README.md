# pdf-unlock

パスワードの分かっている PDF をまとめて解除する道具です。関数集（`python/`・`typescript/`）とは別に、pypdf を使います。

## 使い方

Python 3.13 で使います（CI も 3.13 で確かめています）。依存は `requirements.txt` だけに書きます。

```bash
cd tools/pdf-unlock
pip install -r requirements.txt
jupyter notebook dev.ipynb
```

`dev.ipynb` の「パスワードがわかっている状態での複数ファイルの一括解除」のセルで、フォルダとパスワードを指定して実行します。

## 注意

- AES で暗号化された PDF を開くには `cryptography` が要ります。`requirements.txt` には入っていないので、必要なら `pip install cryptography` を足してください。
- `edit_pdf.py` は書きかけで、定義されていない変数を使っているため動きません。
