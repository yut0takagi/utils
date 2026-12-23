# pdf-unlock

パスワードの分かっている PDF をまとめて解除する道具です。関数集（`python/`・`typescript/`）とは別に、pypdf を使います。

## 使い方

Python 3.13 で使います（CI も 3.13 で確かめています）。依存は `requirements.txt` だけに書きます。notebook は Cursor で開いて実行します。

1. このフォルダに `.venv` を作り、依存を入れる（`.venv` は git に入りません）。

   ```bash
   cd tools/pdf-unlock
   uv venv --python 3.13
   uv pip install -r requirements.txt
   ```

2. このフォルダを Cursor で開く。

   ```bash
   cursor .
   ```

3. 初めてのときだけ、拡張機能のビューで「Jupyter」（`ms-toolsai.jupyter`）を入れる。Cursor に最初から入っている機能では、notebook を表示できてもセルを実行できません。
4. `dev.ipynb` を開き、右上の「カーネルの選択」→「Python Environments...」→ `.venv`（Python 3.13）を選ぶ。
5. 「パスワードがわかっている状態での複数ファイルの一括解除」のセルで、フォルダとパスワードを指定して実行する。

## 注意

- AES で暗号化された PDF を開くには `cryptography` が要ります。`requirements.txt` には入っていないので、必要なら `uv pip install cryptography` で `.venv` に足してください。
- `edit_pdf.py` は書きかけで、定義されていない変数を使っているため動きません。
